-- Nullable: existing comments remain top-level comments.
ALTER TABLE "PostComment" ADD COLUMN "parentCommentId" TEXT;
CREATE INDEX "PostComment_parentCommentId_idx" ON "PostComment"("parentCommentId");
ALTER TABLE "PostComment" ADD CONSTRAINT "PostComment_parentCommentId_fkey"
  FOREIGN KEY ("parentCommentId") REFERENCES "PostComment"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "PostComment" ADD CONSTRAINT "PostComment_no_self_reply"
  CHECK ("parentCommentId" IS NULL OR "parentCommentId" <> "id");
