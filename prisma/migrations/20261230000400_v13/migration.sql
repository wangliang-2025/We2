-- CreateTable
CREATE TABLE "Trash" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "coupleId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "originalId" TEXT NOT NULL,
    "ownerId" TEXT,
    "deletedBy" TEXT NOT NULL,
    "data" TEXT NOT NULL,
    "deletedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" DATETIME NOT NULL,
    CONSTRAINT "Trash_coupleId_fkey" FOREIGN KEY ("coupleId") REFERENCES "Couple" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ArchiveMember" (
    "userId" TEXT NOT NULL,
    "coupleId" TEXT NOT NULL,
    "role" TEXT NOT NULL,

    PRIMARY KEY ("userId", "coupleId"),
    CONSTRAINT "ArchiveMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ArchiveMember_coupleId_fkey" FOREIGN KEY ("coupleId") REFERENCES "Couple" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "DiaryDraft" (
    "userId" TEXT NOT NULL,
    "coupleId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "updatedAt" DATETIME NOT NULL,

    PRIMARY KEY ("userId", "coupleId", "key"),
    CONSTRAINT "DiaryDraft_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "DailyQuote" (
    "userId" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "locale" TEXT NOT NULL,
    "content" TEXT,

    PRIMARY KEY ("userId", "date", "locale"),
    CONSTRAINT "DailyQuote_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Delivery" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "coupleId" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "retryAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Delivery_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "SyncVersion" (
    "coupleId" TEXT NOT NULL,
    "module" TEXT NOT NULL,
    "version" INTEGER NOT NULL,

    PRIMARY KEY ("coupleId", "module"),
    CONSTRAINT "SyncVersion_coupleId_fkey" FOREIGN KEY ("coupleId") REFERENCES "Couple" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- Additive upgrade: existing account and couple rows stay in place.
ALTER TABLE Couple ADD COLUMN archivedAt DATETIME;
ALTER TABLE Couple ADD COLUMN closed BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE Couple ADD COLUMN separationBy TEXT;
ALTER TABLE Couple ADD COLUMN inviteExpiresAt DATETIME;
ALTER TABLE Couple ADD COLUMN anniversarySent TEXT;
ALTER TABLE User ADD COLUMN aiMode TEXT NOT NULL DEFAULT 'daily';
ALTER TABLE User ADD COLUMN readAt DATETIME;
ALTER TABLE User ADD COLUMN readId TEXT;

-- CreateIndex
CREATE INDEX "Trash_coupleId_expiresAt_idx" ON "Trash"("coupleId", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "Trash_kind_originalId_key" ON "Trash"("kind", "originalId");

-- CreateIndex
CREATE INDEX "Delivery_state_retryAt_idx" ON "Delivery"("state", "retryAt");

-- CreateIndex
CREATE INDEX "Delivery_userId_createdAt_idx" ON "Delivery"("userId", "createdAt");


CREATE TRIGGER sync_Photo_INSERT AFTER INSERT ON "Photo"
WHEN EXISTS (SELECT 1 FROM Couple WHERE id = NEW.coupleId)
BEGIN
  INSERT INTO SyncVersion(coupleId,module,version) VALUES(NEW.coupleId,'photos',1)
  ON CONFLICT(coupleId,module) DO UPDATE SET version = version + 1;
END;

CREATE TRIGGER sync_Photo_DELETE AFTER DELETE ON "Photo"
WHEN EXISTS (SELECT 1 FROM Couple WHERE id = OLD.coupleId)
BEGIN
  INSERT INTO SyncVersion(coupleId,module,version) VALUES(OLD.coupleId,'photos',1)
  ON CONFLICT(coupleId,module) DO UPDATE SET version = version + 1;
END;

CREATE TRIGGER sync_Photo_UPDATE AFTER UPDATE ON "Photo"
WHEN EXISTS (SELECT 1 FROM Couple WHERE id = NEW.coupleId)
BEGIN
  INSERT INTO SyncVersion(coupleId,module,version) VALUES(NEW.coupleId,'photos',1)
  ON CONFLICT(coupleId,module) DO UPDATE SET version = version + 1;
END;

CREATE TRIGGER sync_Diary_INSERT AFTER INSERT ON "Diary"
WHEN EXISTS (SELECT 1 FROM Couple WHERE id = NEW.coupleId)
BEGIN
  INSERT INTO SyncVersion(coupleId,module,version) VALUES(NEW.coupleId,'diaries',1)
  ON CONFLICT(coupleId,module) DO UPDATE SET version = version + 1;
END;

CREATE TRIGGER sync_Diary_DELETE AFTER DELETE ON "Diary"
WHEN EXISTS (SELECT 1 FROM Couple WHERE id = OLD.coupleId)
BEGIN
  INSERT INTO SyncVersion(coupleId,module,version) VALUES(OLD.coupleId,'diaries',1)
  ON CONFLICT(coupleId,module) DO UPDATE SET version = version + 1;
END;

CREATE TRIGGER sync_Diary_UPDATE AFTER UPDATE ON "Diary"
WHEN EXISTS (SELECT 1 FROM Couple WHERE id = NEW.coupleId)
BEGIN
  INSERT INTO SyncVersion(coupleId,module,version) VALUES(NEW.coupleId,'diaries',1)
  ON CONFLICT(coupleId,module) DO UPDATE SET version = version + 1;
END;

CREATE TRIGGER sync_Message_INSERT AFTER INSERT ON "Message"
WHEN EXISTS (SELECT 1 FROM Couple WHERE id = NEW.coupleId)
BEGIN
  INSERT INTO SyncVersion(coupleId,module,version) VALUES(NEW.coupleId,'messages',1)
  ON CONFLICT(coupleId,module) DO UPDATE SET version = version + 1;
END;

CREATE TRIGGER sync_Message_DELETE AFTER DELETE ON "Message"
WHEN EXISTS (SELECT 1 FROM Couple WHERE id = OLD.coupleId)
BEGIN
  INSERT INTO SyncVersion(coupleId,module,version) VALUES(OLD.coupleId,'messages',1)
  ON CONFLICT(coupleId,module) DO UPDATE SET version = version + 1;
END;

CREATE TRIGGER sync_Message_UPDATE AFTER UPDATE ON "Message"
WHEN EXISTS (SELECT 1 FROM Couple WHERE id = NEW.coupleId)
BEGIN
  INSERT INTO SyncVersion(coupleId,module,version) VALUES(NEW.coupleId,'messages',1)
  ON CONFLICT(coupleId,module) DO UPDATE SET version = version + 1;
END;

CREATE TRIGGER sync_Anniversary_INSERT AFTER INSERT ON "Anniversary"
WHEN EXISTS (SELECT 1 FROM Couple WHERE id = NEW.coupleId)
BEGIN
  INSERT INTO SyncVersion(coupleId,module,version) VALUES(NEW.coupleId,'anniversaries',1)
  ON CONFLICT(coupleId,module) DO UPDATE SET version = version + 1;
END;

CREATE TRIGGER sync_Anniversary_DELETE AFTER DELETE ON "Anniversary"
WHEN EXISTS (SELECT 1 FROM Couple WHERE id = OLD.coupleId)
BEGIN
  INSERT INTO SyncVersion(coupleId,module,version) VALUES(OLD.coupleId,'anniversaries',1)
  ON CONFLICT(coupleId,module) DO UPDATE SET version = version + 1;
END;

CREATE TRIGGER sync_Anniversary_UPDATE AFTER UPDATE ON "Anniversary"
WHEN EXISTS (SELECT 1 FROM Couple WHERE id = NEW.coupleId)
BEGIN
  INSERT INTO SyncVersion(coupleId,module,version) VALUES(NEW.coupleId,'anniversaries',1)
  ON CONFLICT(coupleId,module) DO UPDATE SET version = version + 1;
END;

CREATE TRIGGER sync_Wish_INSERT AFTER INSERT ON "Wish"
WHEN EXISTS (SELECT 1 FROM Couple WHERE id = NEW.coupleId)
BEGIN
  INSERT INTO SyncVersion(coupleId,module,version) VALUES(NEW.coupleId,'wishes',1)
  ON CONFLICT(coupleId,module) DO UPDATE SET version = version + 1;
END;

CREATE TRIGGER sync_Wish_DELETE AFTER DELETE ON "Wish"
WHEN EXISTS (SELECT 1 FROM Couple WHERE id = OLD.coupleId)
BEGIN
  INSERT INTO SyncVersion(coupleId,module,version) VALUES(OLD.coupleId,'wishes',1)
  ON CONFLICT(coupleId,module) DO UPDATE SET version = version + 1;
END;

CREATE TRIGGER sync_Wish_UPDATE AFTER UPDATE ON "Wish"
WHEN EXISTS (SELECT 1 FROM Couple WHERE id = NEW.coupleId)
BEGIN
  INSERT INTO SyncVersion(coupleId,module,version) VALUES(NEW.coupleId,'wishes',1)
  ON CONFLICT(coupleId,module) DO UPDATE SET version = version + 1;
END;

CREATE TRIGGER sync_Place_INSERT AFTER INSERT ON "Place"
WHEN EXISTS (SELECT 1 FROM Couple WHERE id = NEW.coupleId)
BEGIN
  INSERT INTO SyncVersion(coupleId,module,version) VALUES(NEW.coupleId,'places',1)
  ON CONFLICT(coupleId,module) DO UPDATE SET version = version + 1;
END;

CREATE TRIGGER sync_Place_DELETE AFTER DELETE ON "Place"
WHEN EXISTS (SELECT 1 FROM Couple WHERE id = OLD.coupleId)
BEGIN
  INSERT INTO SyncVersion(coupleId,module,version) VALUES(OLD.coupleId,'places',1)
  ON CONFLICT(coupleId,module) DO UPDATE SET version = version + 1;
END;

CREATE TRIGGER sync_Place_UPDATE AFTER UPDATE ON "Place"
WHEN EXISTS (SELECT 1 FROM Couple WHERE id = NEW.coupleId)
BEGIN
  INSERT INTO SyncVersion(coupleId,module,version) VALUES(NEW.coupleId,'places',1)
  ON CONFLICT(coupleId,module) DO UPDATE SET version = version + 1;
END;

CREATE TRIGGER sync_Mood_INSERT AFTER INSERT ON "Mood"
WHEN EXISTS (SELECT 1 FROM Couple WHERE id = NEW.coupleId)
BEGIN
  INSERT INTO SyncVersion(coupleId,module,version) VALUES(NEW.coupleId,'moods',1)
  ON CONFLICT(coupleId,module) DO UPDATE SET version = version + 1;
END;

CREATE TRIGGER sync_Mood_DELETE AFTER DELETE ON "Mood"
WHEN EXISTS (SELECT 1 FROM Couple WHERE id = OLD.coupleId)
BEGIN
  INSERT INTO SyncVersion(coupleId,module,version) VALUES(OLD.coupleId,'moods',1)
  ON CONFLICT(coupleId,module) DO UPDATE SET version = version + 1;
END;

CREATE TRIGGER sync_Mood_UPDATE AFTER UPDATE ON "Mood"
WHEN EXISTS (SELECT 1 FROM Couple WHERE id = NEW.coupleId)
BEGIN
  INSERT INTO SyncVersion(coupleId,module,version) VALUES(NEW.coupleId,'moods',1)
  ON CONFLICT(coupleId,module) DO UPDATE SET version = version + 1;
END;

CREATE TRIGGER sync_Complaint_INSERT AFTER INSERT ON "Complaint"
WHEN EXISTS (SELECT 1 FROM Couple WHERE id = NEW.coupleId)
BEGIN
  INSERT INTO SyncVersion(coupleId,module,version) VALUES(NEW.coupleId,'complaints',1)
  ON CONFLICT(coupleId,module) DO UPDATE SET version = version + 1;
END;

CREATE TRIGGER sync_Complaint_DELETE AFTER DELETE ON "Complaint"
WHEN EXISTS (SELECT 1 FROM Couple WHERE id = OLD.coupleId)
BEGIN
  INSERT INTO SyncVersion(coupleId,module,version) VALUES(OLD.coupleId,'complaints',1)
  ON CONFLICT(coupleId,module) DO UPDATE SET version = version + 1;
END;

CREATE TRIGGER sync_Complaint_UPDATE AFTER UPDATE ON "Complaint"
WHEN EXISTS (SELECT 1 FROM Couple WHERE id = NEW.coupleId)
BEGIN
  INSERT INTO SyncVersion(coupleId,module,version) VALUES(NEW.coupleId,'complaints',1)
  ON CONFLICT(coupleId,module) DO UPDATE SET version = version + 1;
END;
