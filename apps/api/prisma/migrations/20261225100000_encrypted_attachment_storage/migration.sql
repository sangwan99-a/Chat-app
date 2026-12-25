CREATE TYPE "AttachmentState" AS ENUM ('PENDING', 'READY');

CREATE TABLE "Attachment" (
  "id" UUID NOT NULL,
  "conversationId" UUID NOT NULL,
  "uploaderId" UUID NOT NULL,
  "objectKey" VARCHAR(128) NOT NULL,
  "sizeBytes" BIGINT NOT NULL,
  "state" "AttachmentState" NOT NULL DEFAULT 'PENDING',
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "readyAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Attachment_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Attachment_sizeBytes_check" CHECK ("sizeBytes" > 0 AND "sizeBytes" <= 26214400)
);

CREATE UNIQUE INDEX "Attachment_objectKey_key" ON "Attachment"("objectKey");
CREATE INDEX "Attachment_uploaderId_state_idx" ON "Attachment"("uploaderId", "state");
CREATE INDEX "Attachment_conversationId_state_idx" ON "Attachment"("conversationId", "state");
CREATE INDEX "Attachment_expiresAt_state_idx" ON "Attachment"("expiresAt", "state");

ALTER TABLE "Attachment" ADD CONSTRAINT "Attachment_conversationId_fkey"
  FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Attachment" ADD CONSTRAINT "Attachment_uploaderId_fkey"
  FOREIGN KEY ("uploaderId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
