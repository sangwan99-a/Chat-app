DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "Device"
    WHERE "installationId" IS NOT NULL
      AND "revokedAt" IS NULL
    GROUP BY "installationId"
    HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION 'Cannot enforce one active cryptographic device per installation: duplicate active device records exist. Revoke or reconcile duplicates before applying this migration.';
  END IF;
END $$;

CREATE UNIQUE INDEX "Device_one_active_per_installation"
  ON "Device"("installationId")
  WHERE "installationId" IS NOT NULL AND "revokedAt" IS NULL;
