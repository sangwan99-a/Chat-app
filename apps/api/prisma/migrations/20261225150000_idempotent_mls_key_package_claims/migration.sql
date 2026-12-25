ALTER TABLE "MlsKeyPackage"
  ADD COLUMN "claimedByUserId" UUID,
  ADD COLUMN "claimId" VARCHAR(64);

ALTER TABLE "MlsKeyPackage"
  ADD CONSTRAINT "MlsKeyPackage_claimedByUserId_fkey"
  FOREIGN KEY ("claimedByUserId") REFERENCES "User"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

CREATE UNIQUE INDEX "MlsKeyPackage_claimedByUserId_claimId_key"
  ON "MlsKeyPackage"("claimedByUserId", "claimId");
