-- V1.3.2: Additive columns & unique index for offline drafts, conflict detection, and idempotent messages
ALTER TABLE "Diary" ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "DiaryDraft" ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "DiaryDraft" ADD COLUMN "deleted" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Message" ADD COLUMN "clientMessageId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Message_coupleId_authorId_clientMessageId_key" ON "Message"("coupleId", "authorId", "clientMessageId");
