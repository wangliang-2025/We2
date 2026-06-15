-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_User" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "coupleId" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "avatar" TEXT NOT NULL DEFAULT '🐰',
    "status" TEXT NOT NULL DEFAULT 'sunny',
    "statusText" TEXT,
    "statusUpdatedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "serverChanKey" TEXT,
    "enabledNotifs" TEXT,
    "wechatBindUrl" TEXT,
    "tokenVersion" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "User_coupleId_fkey" FOREIGN KEY ("coupleId") REFERENCES "Couple" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_User" ("avatar", "coupleId", "createdAt", "email", "enabledNotifs", "id", "name", "passwordHash", "role", "serverChanKey", "status", "statusText", "statusUpdatedAt", "wechatBindUrl") SELECT "avatar", "coupleId", "createdAt", "email", "enabledNotifs", "id", "name", "passwordHash", "role", "serverChanKey", "status", "statusText", "statusUpdatedAt", "wechatBindUrl" FROM "User";
DROP TABLE "User";
ALTER TABLE "new_User" RENAME TO "User";
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");
CREATE INDEX "User_coupleId_idx" ON "User"("coupleId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
