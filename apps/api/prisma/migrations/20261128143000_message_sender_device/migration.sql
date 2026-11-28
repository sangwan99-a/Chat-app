ALTER TABLE "Message" ADD COLUMN "senderDeviceId" UUID;
CREATE INDEX "Message_senderDeviceId_idx" ON "Message"("senderDeviceId");
ALTER TABLE "Message" ADD CONSTRAINT "Message_senderDeviceId_fkey"
FOREIGN KEY ("senderDeviceId") REFERENCES "Device"("id") ON DELETE SET NULL ON UPDATE CASCADE;
