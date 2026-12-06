CREATE TABLE "OutboxEvent" (
  "id" UUID NOT NULL,
  "eventType" VARCHAR(80) NOT NULL,
  "aggregateId" UUID NOT NULL,
  "payload" JSONB NOT NULL,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "processedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "OutboxEvent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "OutboxEvent_processedAt_nextAttemptAt_createdAt_idx" ON "OutboxEvent"("processedAt", "nextAttemptAt", "createdAt");
