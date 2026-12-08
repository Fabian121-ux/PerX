// @vitest-environment jsdom

import { act, fireEvent, render, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ setBookmark: vi.fn() }));

vi.mock("@/features/opportunities/actions", () => ({
  setOpportunityBookmarkAction: mocks.setBookmark,
}));

import { FeedSaveButton } from "@/components/dashboard/feed-save-button";
import { FeedbackProvider } from "@/components/ui/feedback-provider";

describe("feed save button", () => {
  beforeEach(() => vi.clearAllMocks());

  it("rolls back optimistic state when the mutation rejects", async () => {
    mocks.setBookmark.mockRejectedValue(new Error("offline"));
    const view = render(
      <FeedbackProvider>
        <FeedSaveButton initialSaved={false} opportunityId="opportunity-1" viewerId="viewer-1" />
      </FeedbackProvider>,
    );

    fireEvent.click(view.getByRole("button", { name: "Save opportunity" }));

    expect(await view.findByRole("alert")).toBeTruthy();
    await waitFor(() =>
      expect(
        view.getByRole("button", { name: "Save opportunity" }).getAttribute(
          "aria-pressed",
        ),
      ).toBe("false"),
    );
  });
  it("responds before persistence and serializes rapid taps to the last desired state", async () => {
    let release!: (value: { success: boolean }) => void;
    mocks.setBookmark.mockImplementationOnce(() => new Promise(resolve => { release = resolve; })).mockResolvedValue({ success: true });
    const onSaved = vi.fn();
    const view = render(<FeedbackProvider><FeedSaveButton initialSaved={false} opportunityId="opportunity-1" viewerId="viewer-1" onSaved={onSaved} /></FeedbackProvider>);
    const button = view.getByRole("button", { name: "Save opportunity" });
    fireEvent.click(button);
    expect(button.getAttribute("aria-pressed")).toBe("true");
    expect(button.hasAttribute("disabled")).toBe(false);
    fireEvent.click(button);
    fireEvent.click(button);
    fireEvent.click(button);
    expect(button.getAttribute("aria-pressed")).toBe("false");
    expect(mocks.setBookmark).toHaveBeenCalledTimes(1);
    expect(mocks.setBookmark).toHaveBeenCalledWith("opportunity-1", true, "viewer-1");
    expect(onSaved).not.toHaveBeenCalled();
    await act(async () => release({ success: true }));
    await waitFor(() => expect(onSaved).toHaveBeenLastCalledWith(false));
    expect(mocks.setBookmark.mock.calls).toEqual([["opportunity-1", true, "viewer-1"], ["opportunity-1", false, "viewer-1"]]);
    expect(button.getAttribute("aria-pressed")).toBe("false");
  });

  it("discards queued intent on account change", async () => {
    let release!: (value: { success: boolean }) => void;
    mocks.setBookmark.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
    const onSaved = vi.fn();
    const element = (viewerId: string) => <FeedbackProvider><FeedSaveButton initialSaved={false} opportunityId="opportunity-1" viewerId={viewerId} onSaved={onSaved} /></FeedbackProvider>;
    const view = render(element("viewer-1"));
    const button = view.getByRole("button", { name: "Save opportunity" });
    fireEvent.click(button);
    fireEvent.click(button);
    view.rerender(element("viewer-2"));
    await act(async () => release({ success: true }));
    expect(mocks.setBookmark).toHaveBeenCalledTimes(1);
    expect(onSaved).not.toHaveBeenCalled();
    expect(view.getByRole("button", { name: "Save opportunity" }).getAttribute("aria-pressed")).toBe("false");
  });
  it("renders a single labelled saved icon control for listing cards", async () => {
    mocks.setBookmark.mockResolvedValue({ success: true });
    const view = render(<FeedbackProvider><FeedSaveButton initialSaved iconOnly itemLabel="A service" opportunityId="opportunity-1" viewerId="viewer-1" /></FeedbackProvider>);
    const button = view.getByRole("button", { name: "Remove A service from saved items" });
    expect(button.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(button);
    expect(view.getByRole("button", { name: "Save A service" }).getAttribute("aria-pressed")).toBe("false");
    await waitFor(() => expect(mocks.setBookmark).toHaveBeenCalledWith("opportunity-1", false, "viewer-1"));
  });
});
