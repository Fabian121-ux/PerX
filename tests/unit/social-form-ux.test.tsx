// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SocialFormState } from "@/lib/social/contracts";

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
import { SocialForm } from "@/components/social/social-form";

const draftKey = "ptahx:comment-draft:viewer:post";
beforeEach(() => { vi.clearAllMocks(); window.sessionStorage.clear(); });
afterEach(cleanup);

describe("social composer UX", () => {
  it("restores a scoped draft and preserves it when the server rejects a submission", async () => {
    window.sessionStorage.setItem(draftKey, "Unsent comment");
    const action = vi.fn(async (): Promise<SocialFormState> => ({ status: "error", message: "Please try again." }));
    render(<SocialForm action={action} fields={{ postId: "post" }} label="Post comment" inputLabel="Your comment" maxLength={2000} draftKey={draftKey} variant="comment" />);
    const input = screen.getByRole("textbox", { name: /Your comment/ });
    await waitFor(() => expect(input).toHaveValue("Unsent comment"));
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Post comment" })); });
    expect(screen.getByRole("alert")).toHaveTextContent("Please try again.");
    expect(input).toHaveValue("Unsent comment");
    expect(window.sessionStorage.getItem(draftKey)).toBe("Unsent comment");
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it("disables blank submissions and clears a draft only after confirmed success", async () => {
    const action = vi.fn(async (): Promise<SocialFormState> => ({ status: "success", id: "comment", message: "Changes saved." }));
    render(<SocialForm action={action} fields={{ postId: "post" }} label="Post comment" inputLabel="Your comment" maxLength={2000} draftKey={draftKey} variant="comment" />);
    const input = screen.getByRole("textbox", { name: /Your comment/ });
    const button = screen.getByRole("button", { name: "Post comment" });
    expect(button).toBeDisabled();
    fireEvent.change(input, { target: { value: "  " } });
    expect(button).toBeDisabled();
    fireEvent.change(input, { target: { value: "Useful comment" } });
    expect(button).toBeEnabled();
    expect(window.sessionStorage.getItem(draftKey)).toBe("Useful comment");
    await act(async () => { fireEvent.click(button); });
    expect(input).toHaveValue("");
    expect(window.sessionStorage.getItem(draftKey)).toBeNull();
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });
});
