"use server";

import { revalidatePath } from "next/cache";
import { getPrisma } from "@/lib/db/prisma";
import { requireUser } from "@/lib/auth/session";
import { redirect, unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { hasCapability } from "@/lib/permissions/capabilities";
import { supportTicketSchema } from "@/lib/validation/support";
import { writeAuditLog } from "@/lib/logging/audit";

export type SupportTicketFormState = {
  fieldErrors?: Record<string, string>;
  message?: string;
  status: "error" | "idle" | "success";
};

function fieldErrorsFromIssues(error: {
  issues: { message: string; path: PropertyKey[] }[];
}) {
  return error.issues.reduce<Record<string, string>>((errors, issue) => {
    const field = issue.path[0];
    if (typeof field === "string" && !errors[field])
      errors[field] = issue.message;
    return errors;
  }, {});
}

export async function createSupportTicketAction(
  _previous: SupportTicketFormState,
  formData: FormData,
): Promise<SupportTicketFormState> {
  const user = await requireUser();

  const parsed = supportTicketSchema.safeParse({
    category: formData.get("category"),
    message: formData.get("message"),
    subject: formData.get("subject"),
  });

  if (!parsed.success) {
    const fieldErrors = fieldErrorsFromIssues(parsed.error);
    return {
      fieldErrors,
      message:
        "We could not send this request yet. Check the highlighted fields.",
      status: "error",
    };
  }

  let ticket: { id: string };
  try {
    ticket = await getPrisma().supportTicket.create({
      data: {
        authorId: user.id,
        subject: parsed.data.subject,
        category: parsed.data.category,
        status: "OPEN",
        messages: {
          create: {
            senderId: user.id,
            body: parsed.data.message,
          },
        },
      },
      select: { id: true },
    });
  } catch {
    return {
      message:
        "Support is temporarily unavailable. Your request was not sent; please try again.",
      status: "error",
    };
  }

  await writeAuditLog({
    actorId: user.id,
    action: "support.ticket_created",
    entityId: ticket.id,
    entityType: "support_ticket",
  });

  revalidatePath("/app/service-center");
  redirect(`/app/service-center?created=${ticket.id}`);
}

const replySchema = z.object({
  ticketId: z.string().min(1).max(128),
  message: z.string().trim().min(1).max(4000),
});

export async function replySupportTicketAction(
  _previous: SupportTicketFormState,
  formData: FormData,
): Promise<SupportTicketFormState> {
  const user = await requireUser();
  const parsed = replySchema.safeParse({ ticketId: formData.get("ticketId"), message: formData.get("message") });
  if (!parsed.success) return { status: "error", message: "Enter a message of up to 4,000 characters." };
  const { ticketId, message } = parsed.data;
  const staff = hasCapability(user.roles, "support:manage");
  try {
    const result = await getPrisma().$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "SupportTicket" WHERE id = ${ticketId} FOR UPDATE`;
      const ticket = await tx.supportTicket.findFirst({
        where: { id: ticketId, ...(staff ? {} : { authorId: user.id }) },
        select: { authorId: true, status: true },
      });
      if (!ticket || ticket.status === "CLOSED" || ticket.status === "RESOLVED") return false;
      const fromStaff = staff && ticket.authorId !== user.id;
      await tx.ticketMessage.create({ data: { ticketId, senderId: user.id, body: message } });
      await tx.supportTicket.update({ where: { id: ticketId }, data: { status: fromStaff ? "WAITING_ON_USER" : "OPEN" } });
      if (fromStaff) await tx.notification.create({ data: {
        userId: ticket.authorId, type: "SUPPORT_REPLY", title: "Support replied",
        body: "A support team member responded to your request.", actionUrl: `/app/service-center/${ticketId}`,
      } });
      await tx.auditLog.create({ data: { actorId: user.id, action: "support.reply_sent", entityType: "support_ticket", entityId: ticketId } });
      return true;
    });
    if (!result) return { status: "error", message: "This request is unavailable or closed." };
  } catch (error) {
    unstable_rethrow(error);
    return { status: "error", message: "Your reply was not sent. Please try again." };
  }
  revalidatePath("/app/service-center");
  revalidatePath(`/app/service-center/${ticketId}`);
  revalidatePath("/admin/support");
  revalidatePath(`/admin/support/${ticketId}`);
  return { status: "success", message: "Reply sent." };
}

export async function updateSupportTicketStatusAction(
  _previous: SupportTicketFormState,
  formData: FormData,
): Promise<SupportTicketFormState> {
  const user = await requireUser();
  if (!hasCapability(user.roles, "support:manage")) return { status: "error", message: "Support management access required." };
  const parsed = z.object({ ticketId: z.string().min(1).max(128), status: z.enum(["OPEN", "IN_PROGRESS", "WAITING_ON_USER", "RESOLVED", "CLOSED"]) }).safeParse({ ticketId: formData.get("ticketId"), status: formData.get("status") });
  if (!parsed.success) return { status: "error", message: "Choose a valid status." };
  const { ticketId, status } = parsed.data;
  try {
    const result = await getPrisma().$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "SupportTicket" WHERE id = ${ticketId} FOR UPDATE`;
      const ticket = await tx.supportTicket.findUnique({ where: { id: ticketId }, select: { authorId: true, status: true } });
      if (!ticket) return false;
      if (ticket.status === status) return true;
      await tx.supportTicket.update({ where: { id: ticketId }, data: { status } });
      await tx.notification.create({ data: { userId: ticket.authorId, type: "SUPPORT", title: "Support request updated", body: `Your request is now ${status.toLowerCase().replaceAll("_", " ")}.`, actionUrl: `/app/service-center/${ticketId}` } });
      await tx.auditLog.create({ data: { actorId: user.id, action: "support.status_changed", entityType: "support_ticket", entityId: ticketId, metadata: { previous: ticket.status, status } } });
      return true;
    });
    if (!result) return { status: "error", message: "Request unavailable." };
  } catch (error) {
    unstable_rethrow(error);
    return { status: "error", message: "Status was not changed. Please try again." };
  }
  revalidatePath("/admin/support");
  revalidatePath(`/admin/support/${ticketId}`);
  revalidatePath("/app/service-center");
  revalidatePath(`/app/service-center/${ticketId}`);
  return { status: "success", message: "Status updated." };
}
