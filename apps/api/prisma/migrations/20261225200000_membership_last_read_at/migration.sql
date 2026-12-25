-- A private per-member read cursor supports unread counts without
-- requiring public read receipts to be enabled.
ALTER TABLE "Membership" ADD COLUMN "lastReadAt" TIMESTAMP(3);
