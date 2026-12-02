// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  block: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock("@/features/network/actions", () => ({ blockUserAction: mocks.block }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mocks.refresh }) }));

import { SocialCommentsList } from "@/components/social/social-comments-list";
import { FeedbackProvider } from "@/components/ui/feedback-provider";

const comments = [
  {
    id: "comment-1", body: "First response", createdAt: "2026-10-20T12:00:00.000Z",
    updatedAt: "2026-10-20T12:00:00.000Z",
    author: { id: "ada-id", name: "Ada", username: "ada", imageUrl: null },
  },
  {
    id: "comment-2", body: "Second response", createdAt: "2026-10-20T12:30:00.000Z",
    updatedAt: "2026-10-20T12:30:00.000Z",
    author: { id: "ada-id", name: "Ada", username: "ada", imageUrl: null },
  },
  {
    id: "comment-3", body: "My own response", createdAt: "2026-10-20T13:00:00.000Z",
    updatedAt: "2026-10-20T13:00:00.000Z",
    author: { id: "me", name: "Me", username: "me", imageUrl: null },
  },
];

beforeEach(() => { vi.clearAllMocks(); mocks.block.mockResolvedValue(undefined); });
afterEach(cleanup);

describe("social comment safety", () => {
  it("renders a clear empty comment state and compact author profile links", () => {
    const { rerender } = render(<FeedbackProvider><SocialCommentsList comments={[]} postId="post-1" viewerId="me" /></FeedbackProvider>);
    expect(screen.getByText("No comments to show here.")).toBeVisible();
    rerender(<FeedbackProvider><SocialCommentsList comments={comments} postId="post-1" viewerId="me" /></FeedbackProvider>);
    expect(screen.getAllByRole("link", { name: "View Ada profile" })).toHaveLength(2);
    expect(screen.queryByText("No comments to show here.")).toBeNull();
  });

  it("provides one contextual menu with member/content reporting, not a separate permalink", async () => {
    render(
      <FeedbackProvider>
        <SocialCommentsList comments={comments} postId="post-1" viewerId="me" />
      </FeedbackProvider>,
    );
    expect(screen.queryByRole("link", { name: /Link to comment/ })).toBeNull();
    const menus = screen.getAllByRole("button", { name: "More options for Ada" });
    fireEvent.pointerDown(menus[0], { button: 0, ctrlKey: false, pointerType: "mouse" });
    expect(await screen.findByRole("menuitem", { name: "Report comment" })).toHaveAttribute(
      "href", "/app/reports/new?targetType=OTHER_CONTENT&targetId=COMMENT%3Acomment-1",
    );
    expect(screen.getByRole("menuitem", { name: "Report member" })).toHaveAttribute(
      "href", "/app/reports/new?targetType=USER&targetId=ada-id",
    );
    expect(screen.getAllByText("My own response").length).toBeGreaterThan(0);
    expect(screen.queryByText("Edit comment")).toBeNull();
  });

  it("keeps editing and deletion behind the owner's menu and requires explicit deletion confirmation", async () => {
    render(<FeedbackProvider><SocialCommentsList comments={comments} postId="post-1" viewerId="me" /></FeedbackProvider>);
    expect(screen.queryByText("Edit comment")).toBeNull();
    expect(screen.queryByText("Delete comment")).toBeNull();
    const trigger = screen.getByRole("button", { name: "Comment options for Me" });
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: "mouse" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Edit comment" }));
    expect(screen.getByLabelText("Comment text")).toHaveValue("My own response");
    fireEvent.click(screen.getByRole("button", { name: "Cancel edit" }));
    expect(screen.queryByLabelText("Comment text")).toBeNull();
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: "mouse" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Delete comment" }));
    expect(screen.getByText("Delete this comment? This cannot be undone.")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Cancel", exact: true }));
    expect(screen.queryByText("Delete this comment? This cannot be undone.")).toBeNull();
  });

  it("hides every comment from a blocked author only after confirmed success", async () => {
    render(
      <FeedbackProvider>
        <SocialCommentsList comments={comments} postId="post-1" viewerId="me" />
      </FeedbackProvider>,
    );
    fireEvent.pointerDown(
      screen.getAllByRole("button", { name: "More options for Ada" })[0],
      { button: 0, ctrlKey: false, pointerType: "mouse" },
    );
    fireEvent.click(await screen.findByRole("menuitem", { name: "Block member" }));
    expect(screen.getByText("First response")).toBeInTheDocument();
    const dialog = await screen.findByRole("dialog");
    const confirmation = Array.from(dialog.querySelectorAll("button")).find((node) =>
      node.textContent?.includes("Block member"),
    );
    if (!confirmation) throw new Error("Block confirmation missing");
    await act(async () => { fireEvent.click(confirmation); await Promise.resolve(); });
    await waitFor(() => expect(mocks.block).toHaveBeenCalledWith("ada-id"));
    await waitFor(() => expect(screen.queryByText("First response")).not.toBeInTheDocument());
    expect(screen.queryByText("Second response")).not.toBeInTheDocument();
    expect(screen.getAllByText("My own response").length).toBeGreaterThan(0);
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
  });

  it("does not offer guests moderation buttons or block the comment's own author", () => {
    const { rerender } = render(
      <FeedbackProvider>
        <SocialCommentsList comments={comments} postId="post-1" />
      </FeedbackProvider>,
    );
    expect(screen.queryByRole("button", { name: /More options for/ })).not.toBeInTheDocument();
    rerender(
      <FeedbackProvider>
        <SocialCommentsList comments={comments} postId="post-1" viewerId="me" />
      </FeedbackProvider>,
    );
    expect(screen.queryByRole("button", { name: "More options for Me" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Comment options for Me" })).toBeInTheDocument();
  });
});
