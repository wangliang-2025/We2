-- CreateTable
CREATE TABLE "BackupJob" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "coupleId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "stage" TEXT NOT NULL,
    "partSize" INTEGER NOT NULL DEFAULT 104857600,
    "totalParts" INTEGER NOT NULL DEFAULT 0,
    "meta" TEXT NOT NULL,
    "result" TEXT,
    "error" TEXT,
    "expiresAt" DATETIME NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "BackupJob_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "BackupJob_userId_coupleId_updatedAt_idx" ON "BackupJob"("userId", "coupleId", "updatedAt");

-- CreateIndex
CREATE INDEX "BackupJob_coupleId_kind_stage_idx" ON "BackupJob"("coupleId", "kind", "stage");

-- CreateIndex
CREATE INDEX "BackupJob_expiresAt_idx" ON "BackupJob"("expiresAt");
