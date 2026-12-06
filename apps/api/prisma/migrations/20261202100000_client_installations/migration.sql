CREATE TABLE "ClientInstallation" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "label" VARCHAR(80) NOT NULL,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ClientInstallation_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "RefreshSession" ADD COLUMN "installationId" UUID;

CREATE INDEX "ClientInstallation_userId_revokedAt_idx"
    ON "ClientInstallation"("userId", "revokedAt");
CREATE INDEX "RefreshSession_installationId_revokedAt_idx"
    ON "RefreshSession"("installationId", "revokedAt");

ALTER TABLE "ClientInstallation"
    ADD CONSTRAINT "ClientInstallation_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "RefreshSession"
    ADD CONSTRAINT "RefreshSession_installationId_fkey"
    FOREIGN KEY ("installationId") REFERENCES "ClientInstallation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
