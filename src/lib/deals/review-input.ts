import { z } from "zod";

export const reviewInputSchema = z.object({
  dealId: z.string().cuid(),
  subjectId: z.string().cuid(),
  rating: z.enum(["1", "2", "3", "4", "5"]).transform(Number),
  title: z.string().trim().min(1).max(120),
  body: z.string().trim().min(1).max(1200),
});
