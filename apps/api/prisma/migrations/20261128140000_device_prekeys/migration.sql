ALTER TABLE "Device"
ADD COLUMN "signedPreKeySignature" TEXT;

CREATE TABLE "OneTimePreKey" (
  "id" UUID NOT NULL,
  "deviceId" UUID NOT NULL,
  "keyId" INTEGER NOT NULL,
  "publicKey" TEXT NOT NULL,
  "consumedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "OneTimePreKey_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "OneTimePreKey_deviceId_keyId_key" ON "OneTimePreKey"("deviceId", "keyId");
CREATE INDEX "OneTimePreKey_deviceId_consumedAt_idx" ON "OneTimePreKey"("deviceId", "consumedAt");
ALTER TABLE "OneTimePreKey" ADD CONSTRAINT "OneTimePreKey_deviceId_fkey"
FOREIGN KEY ("deviceId") REFERENCES "Device"("id") ON DELETE CASCADE ON UPDATE CASCADE;
