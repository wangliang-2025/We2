-- V1.3.3: Additive fields for per-event notification routing, quiet hours, backup AI, and usage tracking
ALTER TABLE "User" ADD COLUMN "notifPrefs" TEXT;
ALTER TABLE "User" ADD COLUMN "aiBackupConfig" TEXT;
ALTER TABLE "User" ADD COLUMN "aiPrefs" TEXT;

ALTER TABLE "Delivery" ADD COLUMN "eventId" TEXT;
ALTER TABLE "Delivery" ADD COLUMN "targetUrl" TEXT;
ALTER TABLE "Delivery" ADD COLUMN "errorCode" TEXT;
ALTER TABLE "Delivery" ADD COLUMN "deferredUntil" DATETIME;

CREATE UNIQUE INDEX "Delivery_userId_channel_eventId_key" ON "Delivery"("userId", "channel", "eventId");

CREATE TABLE "AiUsage" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "coupleId" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "feature" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "model" TEXT,
    "promptTokens" INTEGER,
    "completionTokens" INTEGER,
    "totalTokens" INTEGER,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AiUsage_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "AiUsage_userId_date_outcome_idx" ON "AiUsage"("userId", "date", "outcome");
CREATE INDEX "AiUsage_userId_month_idx" ON "AiUsage"("userId", "month");
