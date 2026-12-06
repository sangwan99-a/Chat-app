ALTER TABLE "Device" ADD COLUMN "installationId" UUID;

CREATE INDEX "Device_installationId_revokedAt_idx"
    ON "Device"("installationId", "revokedAt");

ALTER TABLE "Device"
    ADD CONSTRAINT "Device_installationId_fkey"
    FOREIGN KEY ("installationId") REFERENCES "ClientInstallation"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
