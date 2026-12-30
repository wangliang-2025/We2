-- V1.4.2: Message reply quotes, private favorites, photo likes, single-level entry comments, and couple preferences
ALTER TABLE "Message" ADD COLUMN "replyToId" TEXT;
CREATE INDEX "Message_coupleId_replyToId_idx" ON "Message"("coupleId", "replyToId");

CREATE TABLE "Favorite" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "coupleId" TEXT NOT NULL,
    "targetType" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Favorite_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Favorite_coupleId_fkey" FOREIGN KEY ("coupleId") REFERENCES "Couple" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "PhotoLike" (
    "photoId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "coupleId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY ("photoId", "userId"),
    CONSTRAINT "PhotoLike_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PhotoLike_coupleId_fkey" FOREIGN KEY ("coupleId") REFERENCES "Couple" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "EntryComment" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "coupleId" TEXT NOT NULL,
    "targetType" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "parentId" TEXT,
    "content" TEXT NOT NULL,
    "deleted" BOOLEAN NOT NULL DEFAULT false,
    "clientOpId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "EntryComment_coupleId_fkey" FOREIGN KEY ("coupleId") REFERENCES "Couple" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "EntryComment_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "PreferenceItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "coupleId" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "note" TEXT,
    "shared" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "PreferenceItem_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PreferenceItem_coupleId_fkey" FOREIGN KEY ("coupleId") REFERENCES "Couple" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "Favorite_userId_coupleId_targetType_targetId_key" ON "Favorite"("userId", "coupleId", "targetType", "targetId");
CREATE INDEX "Favorite_userId_coupleId_createdAt_idx" ON "Favorite"("userId", "coupleId", "createdAt");
CREATE INDEX "PhotoLike_coupleId_photoId_idx" ON "PhotoLike"("coupleId", "photoId");
CREATE UNIQUE INDEX "EntryComment_coupleId_authorId_clientOpId_key" ON "EntryComment"("coupleId", "authorId", "clientOpId");
CREATE INDEX "EntryComment_coupleId_targetType_targetId_createdAt_id_idx" ON "EntryComment"("coupleId", "targetType", "targetId", "createdAt", "id");
CREATE INDEX "EntryComment_coupleId_parentId_idx" ON "EntryComment"("coupleId", "parentId");
CREATE INDEX "PreferenceItem_userId_coupleId_category_idx" ON "PreferenceItem"("userId", "coupleId", "category");
CREATE INDEX "PreferenceItem_coupleId_shared_idx" ON "PreferenceItem"("coupleId", "shared");

CREATE TRIGGER sync_PhotoLike_INSERT AFTER INSERT ON "PhotoLike"
WHEN EXISTS (SELECT 1 FROM Couple WHERE id = NEW.coupleId)
BEGIN
  INSERT INTO SyncVersion(coupleId,module,version) VALUES(NEW.coupleId,'interactions',1)
  ON CONFLICT(coupleId,module) DO UPDATE SET version = version + 1;
END;

CREATE TRIGGER sync_PhotoLike_DELETE AFTER DELETE ON "PhotoLike"
WHEN EXISTS (SELECT 1 FROM Couple WHERE id = OLD.coupleId)
BEGIN
  INSERT INTO SyncVersion(coupleId,module,version) VALUES(OLD.coupleId,'interactions',1)
  ON CONFLICT(coupleId,module) DO UPDATE SET version = version + 1;
END;

CREATE TRIGGER sync_EntryComment_INSERT AFTER INSERT ON "EntryComment"
WHEN EXISTS (SELECT 1 FROM Couple WHERE id = NEW.coupleId)
BEGIN
  INSERT INTO SyncVersion(coupleId,module,version) VALUES(NEW.coupleId,'interactions',1)
  ON CONFLICT(coupleId,module) DO UPDATE SET version = version + 1;
END;

CREATE TRIGGER sync_EntryComment_UPDATE AFTER UPDATE ON "EntryComment"
WHEN EXISTS (SELECT 1 FROM Couple WHERE id = NEW.coupleId)
BEGIN
  INSERT INTO SyncVersion(coupleId,module,version) VALUES(NEW.coupleId,'interactions',1)
  ON CONFLICT(coupleId,module) DO UPDATE SET version = version + 1;
END;

CREATE TRIGGER sync_EntryComment_DELETE AFTER DELETE ON "EntryComment"
WHEN EXISTS (SELECT 1 FROM Couple WHERE id = OLD.coupleId)
BEGIN
  INSERT INTO SyncVersion(coupleId,module,version) VALUES(OLD.coupleId,'interactions',1)
  ON CONFLICT(coupleId,module) DO UPDATE SET version = version + 1;
END;

CREATE TRIGGER sync_PreferenceItem_INSERT AFTER INSERT ON "PreferenceItem"
WHEN EXISTS (SELECT 1 FROM Couple WHERE id = NEW.coupleId)
BEGIN
  INSERT INTO SyncVersion(coupleId,module,version) VALUES(NEW.coupleId,'preferences',1)
  ON CONFLICT(coupleId,module) DO UPDATE SET version = version + 1;
END;

CREATE TRIGGER sync_PreferenceItem_UPDATE AFTER UPDATE ON "PreferenceItem"
WHEN EXISTS (SELECT 1 FROM Couple WHERE id = NEW.coupleId)
BEGIN
  INSERT INTO SyncVersion(coupleId,module,version) VALUES(NEW.coupleId,'preferences',1)
  ON CONFLICT(coupleId,module) DO UPDATE SET version = version + 1;
END;

CREATE TRIGGER sync_PreferenceItem_DELETE AFTER DELETE ON "PreferenceItem"
WHEN EXISTS (SELECT 1 FROM Couple WHERE id = OLD.coupleId)
BEGIN
  INSERT INTO SyncVersion(coupleId,module,version) VALUES(OLD.coupleId,'preferences',1)
  ON CONFLICT(coupleId,module) DO UPDATE SET version = version + 1;
END;
