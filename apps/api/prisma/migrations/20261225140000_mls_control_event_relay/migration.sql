CREATE TYPE "MlsRelayEventType" AS ENUM ('WELCOME', 'COMMIT');

CREATE TABLE "MlsRelayEvent" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "conversationId" UUID NOT NULL,
  "senderId" UUID NOT NULL,
  "senderDeviceId" UUID NOT NULL,
  "clientEventId" VARCHAR(64) NOT NULL,
  "eventType" "MlsRelayEventType" NOT NULL,
  "epoch" INTEGER NOT NULL,
  "payloadSha256" CHAR(64) NOT NULL,
  "payload" BYTEA NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MlsRelayEvent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "MlsRelayEvent_conversationId_clientEventId_key"
  ON "MlsRelayEvent"("conversationId", "clientEventId");
CREATE INDEX "MlsRelayEvent_conversationId_createdAt_id_idx"
  ON "MlsRelayEvent"("conversationId", "createdAt", "id");
CREATE INDEX "MlsRelayEvent_createdAt_idx" ON "MlsRelayEvent"("createdAt");

ALTER TABLE "MlsRelayEvent" ADD CONSTRAINT "MlsRelayEvent_conversationId_fkey"
  FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MlsRelayEvent" ADD CONSTRAINT "MlsRelayEvent_senderId_fkey"
  FOREIGN KEY ("senderId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MlsRelayEvent" ADD CONSTRAINT "MlsRelayEvent_senderDeviceId_fkey"
  FOREIGN KEY ("senderDeviceId") REFERENCES "Device"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
