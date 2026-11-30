import { describe, expect, it } from "vitest";
import { reviewInputSchema } from "@/lib/deals/review-input";

const valid = {
  dealId: "c123456789012345678901234",
  subjectId: "c223456789012345678901234",
  rating: "5",
  title: "  Good delivery  ",
  body: "  The agreed work was delivered.  ",
};

describe("completed-deal review validation", () => {
  it("accepts and trims a valid review without changing its rating", () => {
    expect(reviewInputSchema.parse(valid)).toEqual({
      ...valid, rating: 5, title: "Good delivery", body: "The agreed work was delivered.",
    });
  });
  it.each(["", "0", "6", "2.5", "NaN", "1e0", " 5 "])("rejects invalid rating %s instead of clamping", (rating) => {
    expect(reviewInputSchema.safeParse({ ...valid, rating }).success).toBe(false);
  });
  it("rejects whitespace-only, oversized and missing fields", () => {
    for (const patch of [{ title: " " }, { body: "" }, { title: "a".repeat(121) }, { body: "a".repeat(1201) }, { dealId: "bad" }, { subjectId: null }]) {
      expect(reviewInputSchema.safeParse({ ...valid, ...patch }).success).toBe(false);
    }
  });
});
