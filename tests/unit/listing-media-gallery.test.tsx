// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/image", async () => {
  const React = await import("react");
  return {
    default: ({ alt, src, onError }: { alt: string; src: string; onError?: () => void }) =>
      React.createElement("img", { alt, src, onError }),
  };
});

import { ListingMediaGallery } from "@/components/opportunities/listing-media-gallery";

afterEach(cleanup);

describe("listing media carousel", () => {
  const photos = [
    { src: "/photo-one.jpg", alt: "Front" },
    { src: "/photo-two.jpg", alt: "Back" },
  ];

  it("supports previous and next photos with an accessible counter", () => {
    render(<ListingMediaGallery photos={photos} />);
    expect(screen.getByRole("img", { name: "Front" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Next photo" }));
    expect(screen.getByRole("img", { name: "Back" })).toBeTruthy();
    expect(screen.getByText("2 / 2")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Previous photo" }));
    expect(screen.getByRole("img", { name: "Front" })).toBeTruthy();
  });

  it("shows a fallback for a failed image without blocking other photos", () => {
    render(<ListingMediaGallery photos={photos} />);
    fireEvent.error(screen.getByRole("img", { name: "Front" }));
    expect(screen.getByRole("status").textContent).toContain("Media unavailable");
    fireEvent.click(screen.getByRole("button", { name: "Next photo" }));
    expect(screen.getByRole("img", { name: "Back" })).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("supports keyboard controls and hides inactive controls for one image", () => {
    const view = render(<ListingMediaGallery photos={photos} />);
    fireEvent.keyDown(screen.getByRole("region", { name: "Listing photos" }), { key: "ArrowRight" });
    expect(screen.getByRole("img", { name: "Back" })).toBeTruthy();
    view.rerender(<ListingMediaGallery photos={[photos[0]]} />);
    expect(screen.queryByRole("button", { name: "Next photo" })).toBeNull();
    expect(screen.getByRole("img", { name: "Front" })).toBeTruthy();
  });

  it("keeps navigation correct after the last selected photo is removed", () => {
    const third = { src: "/photo-three.jpg", alt: "Side" };
    const view = render(<ListingMediaGallery photos={[...photos, third]} />);
    fireEvent.click(screen.getByRole("button", { name: "Previous photo" }));
    expect(screen.getByRole("img", { name: "Side" })).toBeTruthy();
    view.rerender(<ListingMediaGallery photos={photos} />);
    expect(screen.getByRole("img", { name: "Back" })).toBeTruthy();
    expect(screen.getByText("2 / 2")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Next photo" }));
    expect(screen.getByRole("img", { name: "Front" })).toBeTruthy();
    view.rerender(<ListingMediaGallery photos={[]} />);
    expect(screen.queryByRole("img")).toBeNull();
    view.rerender(<ListingMediaGallery photos={[photos[0]]} />);
    expect(screen.getByRole("img", { name: "Front" })).toBeTruthy();
  });
});
