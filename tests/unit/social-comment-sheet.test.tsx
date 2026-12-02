// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SocialPostCard } from "@/components/social/social-post-card";
const mocks = vi.hoisted(() => ({ create: vi.fn(), refresh: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mocks.refresh, push: mocks.push }) }));
vi.mock("@/features/social/actions", () => ({
  createCommentAction: mocks.create, setPostReactionAction: vi.fn(),
  deleteCommentAction: vi.fn(), editCommentAction: vi.fn(),
}));
vi.mock("@/components/social/social-author-actions", () => ({ SocialAuthorActions: () => null }));
vi.mock("@/components/feed/share-button", () => ({ ShareButton: () => null }));
const author = { id: "author", name: "Ada", username: "ada", imageUrl: null };
const post = { kind: "SOCIAL_POST" as const, id: "post-1", body: "A real update", author, publishedAt: "2026-11-30T12:00:00Z", reactionCount: 0, commentCount: 1, viewerReaction: null };
const parent = { id: "comment-1", body: "How does this work?", author, createdAt: "2026-11-30T12:00:00Z", updatedAt: "2026-11-30T12:00:00Z" };
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.clearAllMocks(); });
describe("in-feed comments", () => {
  it("uses the same on-demand drawer for a full post and guests", async () => {
    const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ comments: [parent], count: 1, nextCursor: null }) });
    vi.stubGlobal("fetch", fetcher);
    const guestPost = { ...post };
    const { viewerReaction: _viewerReaction, ...publicPost } = guestPost;
    void _viewerReaction;
    render(<SocialPostCard post={publicPost} fullBody />);
    expect(fetcher).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Comment", exact: true }));
    expect(await screen.findByText(parent.body)).toBeVisible();
    expect(screen.getByRole("link", { name: "Sign in to join the conversation" })).toHaveAttribute("href", expect.stringContaining("/sign-in?next="));
    expect(screen.queryByRole("button", { name: "Post comment" })).toBeNull();
  });

  it("dismisses a long downward drag, but not short or cancelled gestures", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ comments: [], count: 0, nextCursor: null }) }));
    render(<SocialPostCard post={post} viewerId="viewer" flat />);
    fireEvent.click(screen.getByRole("button", { name: "Comment" }));
    await screen.findByText("No comments to show here.");
    const handle = screen.getByTestId("comment-sheet-drag-handle");
    function pointer(type: string, y: number) {
      const event = new MouseEvent(type, { bubbles: true, button: 0, clientY: y });
      Object.defineProperties(event, { pointerId: { value: 1 }, isPrimary: { value: true } });
      fireEvent(handle, event);
    }
    pointer("pointerdown", 100);
    pointer("pointermove", 120);
    pointer("pointerup", 120);
    expect(screen.getByRole("dialog", { name: "Comments" })).toBeVisible();
    pointer("pointerdown", 100);
    pointer("pointermove", 250);
    pointer("pointercancel", 250);
    expect(screen.getByRole("dialog", { name: "Comments" })).toBeVisible();
    pointer("pointerdown", 100);
    pointer("pointermove", 250);
    pointer("pointerup", 250);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it("loads only when opened, persists a reply and closes back to the original post", async () => {
    const fetcher = vi.fn().mockResolvedValueOnce({ ok: true, json: async () => ({ comments: [parent], count: 1, nextCursor: null }) }).mockResolvedValue({ ok: true, json: async () => ({ comments: [parent, { ...parent, id: "reply-1", body: "This is an answer", replyTo: { id: parent.id, authorId: author.id, authorName: author.name } }], count: 2, nextCursor: null }) });
    vi.stubGlobal("fetch", fetcher);
    mocks.create.mockResolvedValue({ status: "success", id: "reply-1" });
    render(<SocialPostCard post={post} viewerId="viewer" flat />);
    expect(fetcher).not.toHaveBeenCalled();
    const trigger = screen.getByRole("button", { name: "Comment" });
    fireEvent.click(trigger);
    expect(await screen.findByRole("dialog", { name: "Comments" })).toBeVisible();
    expect(await screen.findByText(parent.body)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Reply" }));
    expect(screen.getByText(/Replying to/)).toBeVisible();
    fireEvent.change(screen.getByLabelText("Your reply"), { target: { value: "This is an answer" } });
    fireEvent.click(screen.getByRole("button", { name: "Post reply" }));
    await waitFor(() => expect(mocks.create).toHaveBeenCalled());
    expect(mocks.create.mock.calls[0][1].get("parentCommentId")).toBe(parent.id);
    expect(await screen.findByText("This is an answer")).toBeVisible();
    await waitFor(() => expect(screen.getByRole("button", { name: "Close comments" })).not.toBeDisabled());
    fireEvent.click(screen.getByRole("button", { name: "Close comments" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByTestId("comment-count")).toHaveTextContent("2 comments");
    expect(mocks.push).not.toHaveBeenCalled();
    expect(mocks.refresh).not.toHaveBeenCalled();
  });
});
