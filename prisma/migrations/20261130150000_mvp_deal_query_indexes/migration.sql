-- Additive indexes for the participant-scoped Deal room and conversation proposal queries.
-- No existing rows, permissions, or constraints are changed.
CREATE INDEX "DealMilestone_dealId_status_idx" ON "DealMilestone"("dealId", "status");
CREATE INDEX "Delivery_dealId_createdAt_idx" ON "Delivery"("dealId", "createdAt");
CREATE INDEX "Delivery_milestoneId_status_idx" ON "Delivery"("milestoneId", "status");
CREATE INDEX "Approval_dealId_idx" ON "Approval"("dealId");
CREATE INDEX "Release_dealId_idx" ON "Release"("dealId");
CREATE INDEX "Proposal_conversationId_status_idx" ON "Proposal"("conversationId", "status");
