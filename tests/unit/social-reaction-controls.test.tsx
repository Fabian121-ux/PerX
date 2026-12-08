// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SocialPostView } from "@/lib/social/contracts";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/features/social/actions", () => ({ setPostReactionAction: vi.fn() }));
vi.mock("@/components/feed/share-button", () => ({ ShareButton: () => null }));
vi.mock("@/components/social/social-author-actions", () => ({ SocialAuthorActions: () => null }));

import { SocialPostCard } from "@/components/social/social-post-card";
import { setPostReactionAction } from "@/features/social/actions";

const post: SocialPostView = {
  kind: "SOCIAL_POST",
  id: "post-1",
  body: "New community update",
  author: { id: "author-1", name: "Ada", username: "ada", imageUrl: null },
  publishedAt: "2026-11-20T12:00:00.000Z",
  commentCount: 0,
  reactionCount: 1,
  viewerReaction: "LIKE",
};

beforeEach(() => {
  vi.mocked(setPostReactionAction).mockResolvedValue({ status: "success", id: "post-1" });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe("mobile social reaction controls", () => {
  it("renders Home posts directly on the feed body with no card surface or shadow", () => {
    const { rerender } = render(<SocialPostCard post={post} viewerId="viewer-1" flat />);
    const article = screen.getByRole("article");
    expect(article).toHaveClass("bg-transparent", "border-b");
    expect(article).not.toHaveClass("rounded-2xl", "shadow-sm");
    rerender(<SocialPostCard post={post} viewerId="viewer-1" />);
    expect(article).toHaveClass("rounded-2xl", "shadow-sm");
  });

  it("expands long feed posts in place and keeps full post details readable", () => {
    const body = "First paragraph. ".repeat(35) + "Final sentence.";
    const { rerender } = render(<SocialPostCard post={{ ...post, body }} viewerId="viewer-1" />);
    expect(screen.queryByText(/Final sentence/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Read more" }));
    expect(screen.getByText(/Final sentence/)).toBeVisible();
    expect(screen.getByRole("button", { name: "Show less" })).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(screen.getByRole("button", { name: "Show less" }));
    expect(screen.queryByText(/Final sentence/)).toBeNull();
    rerender(<SocialPostCard post={{ ...post, body }} viewerId="viewer-1" fullBody />);
    expect(screen.getByText(/Final sentence/)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Read more" })).toBeNull();
  });

  it("toggles one Like and plays a burst immediately", async () => {
    const action = vi.mocked(setPostReactionAction);
    render(<SocialPostCard post={{ ...post, viewerReaction: null, reactionCount: 0 }} viewerId="viewer-1" />);
    const like = screen.getByRole("button", { name: "Like" });
    expect(like).toHaveAttribute("aria-pressed", "false");
    expect(like).toHaveClass("min-h-11");
    expect(screen.queryByRole("button", { name: "More reactions" })).toBeNull();
    await act(async () => { fireEvent.click(like); });
    expect(action.mock.calls[0][1].get("kind")).toBe("LIKE");
    expect(like).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("reaction-count")).toHaveTextContent("1 like");
    expect(like.querySelector(".ptahx-like-pop")).not.toBeNull();
    await act(async () => { fireEvent.click(like); });
    expect(action.mock.calls[1][1].get("kind")).toBe("");
    expect(like).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByTestId("reaction-count")).toHaveTextContent("0 likes");
    expect(like.querySelector(".ptahx-like-pop")).toBeNull();
  });
  it("updates immediately while a delayed database save is still pending", async () => {
    let finish!: (value: Awaited<ReturnType<typeof setPostReactionAction>>) => void;
    vi.mocked(setPostReactionAction).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    render(<SocialPostCard post={{ ...post, viewerReaction: null, reactionCount: 0 }} viewerId="viewer-1" />);
    const like = screen.getByRole("button", { name: "Like" });
    fireEvent.click(like);
    expect(like).toBeEnabled();
    expect(like).toHaveAttribute("aria-pressed", "true");
    expect(like.querySelector(".ptahx-like-pop")).not.toBeNull();
    expect(screen.getByTestId("reaction-count")).toHaveTextContent("1 like");
    expect(screen.queryByText("Saving…")).toBeNull();
    expect(vi.mocked(setPostReactionAction).mock.calls[0][1].get("expectedViewer")).toBe("viewer-1");
    await act(async () => { finish({ status: "success", id: "post-1" }); });
    expect(screen.getByTestId("reaction-count")).toHaveTextContent("1 like");
  });
  it("serializes and coalesces rapid Like/unlike taps without count drift", async () => {
    let finish!: (value: Awaited<ReturnType<typeof setPostReactionAction>>) => void;
    const action = vi.mocked(setPostReactionAction);
    action.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const { rerender } = render(<SocialPostCard post={{ ...post, viewerReaction: null, reactionCount: 5 }} viewerId="viewer-1" />);
    const like = screen.getByRole("button", { name: "Like" });
    fireEvent.click(like);
    fireEvent.click(like);
    fireEvent.click(like);
    fireEvent.click(like);
    expect(action).toHaveBeenCalledTimes(1);
    expect(like).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByTestId("reaction-count")).toHaveTextContent("5 likes");
    rerender(<SocialPostCard post={{ ...post, viewerReaction: "LIKE", reactionCount: 7 }} viewerId="viewer-1" />);
    expect(screen.getByTestId("reaction-count")).toHaveTextContent("6 likes");
    await act(async () => { finish({ status: "success", id: "post-1" }); });
    expect(action).toHaveBeenCalledTimes(2);
    expect(action.mock.calls[1][1].get("kind")).toBe("");
    expect(screen.getByTestId("reaction-count")).toHaveTextContent("6 likes");
    rerender(<SocialPostCard post={{ ...post, viewerReaction: null, reactionCount: 6 }} viewerId="viewer-1" />);
    expect(screen.getByTestId("reaction-count")).toHaveTextContent("6 likes");
  });
  it("rolls back rejected transport without leaking exception details", async () => {
    let reject!: (reason: Error) => void;
    vi.mocked(setPostReactionAction).mockImplementationOnce(() => new Promise((_, fail) => { reject = fail; }));
    render(<SocialPostCard post={{ ...post, viewerReaction: null, reactionCount: 0 }} viewerId="viewer-1" />);
    const like = screen.getByRole("button", { name: "Like" });
    fireEvent.click(like);
    expect(screen.getByTestId("reaction-count")).toHaveTextContent("1 like");
    await act(async () => { reject(new Error("internal transport detail")); });
    expect(like).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByTestId("reaction-count")).toHaveTextContent("0 likes");
    expect(screen.getByRole("alert")).toHaveTextContent("Couldn't save your like");
    expect(screen.queryByText("internal transport detail")).toBeNull();
  });
  it("does not send a queued toggle after the viewer changes", async () => {
    let finish!: (value: Awaited<ReturnType<typeof setPostReactionAction>>) => void;
    const action = vi.mocked(setPostReactionAction);
    action.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const { rerender } = render(<SocialPostCard post={{ ...post, viewerReaction: null, reactionCount: 0 }} viewerId="viewer-1" />);
    const like = screen.getByRole("button", { name: "Like" });
    fireEvent.click(like);
    fireEvent.click(like);
    rerender(<SocialPostCard post={{ ...post, viewerReaction: null, reactionCount: 0 }} viewerId="viewer-2" />);
    await act(async () => { finish({ status: "success", id: "post-1" }); });
    expect(action).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Like" })).toHaveAttribute("aria-pressed", "false");
  });
  it("retains legacy engagement as a selected Like", async () => {
    render(<SocialPostCard post={{ ...post, viewerReaction: "SUPPORT" }} viewerId="viewer-1" />);
    const like = screen.getByRole("button", { name: "Like" });
    expect(like).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("reaction-count")).toHaveTextContent("1 like");
    expect(like.querySelector(".ptahx-like-pop")).toBeNull();
    await act(async () => { fireEvent.click(like); });
    expect(screen.getByTestId("reaction-count")).toHaveTextContent("0 likes");
  });
  it("rolls back a failed optimistic Like", async () => {
    vi.mocked(setPostReactionAction).mockResolvedValueOnce({ status: "error", message: "Temporarily unavailable." });
    render(<SocialPostCard post={{ ...post, viewerReaction: null, reactionCount: 0 }} viewerId="viewer-1" />);
    const like = screen.getByRole("button", { name: "Like" });
    await act(async () => { fireEvent.click(like); });
    expect(screen.getByRole("alert")).toHaveTextContent("Temporarily unavailable");
    expect(like).toHaveAttribute("aria-pressed", "false");
    expect(like.querySelector(".ptahx-like-pop")).toBeNull();
    expect(screen.getByTestId("reaction-count")).toHaveTextContent("0 likes");
  });
  it("renders one labeled guest link with a safe sign-in return path", () => {
    const guestPost: SocialPostView = { ...post };
    delete guestPost.viewerReaction;
    render(<SocialPostCard post={guestPost} />);
    const link = screen.getByRole("link", { name: "Sign in to like" });
    expect(link).toHaveClass("min-h-11");
    expect(link.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    expect(link).toHaveTextContent("Sign in to like");
    expect(link.getAttribute("href")).toContain("/sign-in?next=");
    expect(screen.queryByRole("link", { name: "Celebrate" })).toBeNull();
  });
});
