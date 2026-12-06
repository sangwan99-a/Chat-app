ALTER TABLE "Membership" ADD COLUMN "archivedAt" TIMESTAMP(3), ADD COLUMN "mutedUntil" TIMESTAMP(3);

CREATE INDEX "Membership_userId_archivedAt_idx" ON "Membership"("userId", "archivedAt");
