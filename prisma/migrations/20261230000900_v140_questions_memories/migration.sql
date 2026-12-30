-- V1.4.0: Daily questions, answers, custom questions, bookmarks, and sync triggers
CREATE TABLE "DailyQuestion" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "coupleId" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "promptKey" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "questionZh" TEXT NOT NULL,
    "questionEn" TEXT NOT NULL,
    "skipped" BOOLEAN NOT NULL DEFAULT false,
    "revealedAt" DATETIME,
    "revealedOn" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DailyQuestion_coupleId_fkey" FOREIGN KEY ("coupleId") REFERENCES "Couple" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "DailyAnswer" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "questionId" TEXT NOT NULL,
    "coupleId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "DailyAnswer_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "DailyQuestion" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "DailyAnswer_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "CustomQuestion" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "coupleId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "questionZh" TEXT NOT NULL,
    "questionEn" TEXT NOT NULL,
    "usedOn" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CustomQuestion_coupleId_fkey" FOREIGN KEY ("coupleId") REFERENCES "Couple" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "QuestionBookmark" (
    "userId" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "coupleId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY ("userId", "questionId"),
    CONSTRAINT "QuestionBookmark_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "DailyQuestion_coupleId_date_key" ON "DailyQuestion"("coupleId", "date");
CREATE INDEX "DailyQuestion_coupleId_revealedOn_idx" ON "DailyQuestion"("coupleId", "revealedOn");
CREATE UNIQUE INDEX "DailyAnswer_questionId_userId_key" ON "DailyAnswer"("questionId", "userId");
CREATE INDEX "DailyAnswer_coupleId_userId_idx" ON "DailyAnswer"("coupleId", "userId");
CREATE INDEX "CustomQuestion_coupleId_usedOn_idx" ON "CustomQuestion"("coupleId", "usedOn");
CREATE INDEX "QuestionBookmark_userId_coupleId_idx" ON "QuestionBookmark"("userId", "coupleId");

CREATE TRIGGER sync_DailyQuestion_INSERT AFTER INSERT ON "DailyQuestion"
WHEN EXISTS (SELECT 1 FROM Couple WHERE id = NEW.coupleId)
BEGIN
  INSERT INTO SyncVersion(coupleId,module,version) VALUES(NEW.coupleId,'questions',1)
  ON CONFLICT(coupleId,module) DO UPDATE SET version = version + 1;
END;

CREATE TRIGGER sync_DailyQuestion_UPDATE AFTER UPDATE ON "DailyQuestion"
WHEN EXISTS (SELECT 1 FROM Couple WHERE id = NEW.coupleId)
BEGIN
  INSERT INTO SyncVersion(coupleId,module,version) VALUES(NEW.coupleId,'questions',1)
  ON CONFLICT(coupleId,module) DO UPDATE SET version = version + 1;
END;

CREATE TRIGGER sync_DailyAnswer_INSERT AFTER INSERT ON "DailyAnswer"
WHEN EXISTS (SELECT 1 FROM Couple WHERE id = NEW.coupleId)
BEGIN
  INSERT INTO SyncVersion(coupleId,module,version) VALUES(NEW.coupleId,'questions',1)
  ON CONFLICT(coupleId,module) DO UPDATE SET version = version + 1;
END;

CREATE TRIGGER sync_DailyAnswer_DELETE AFTER DELETE ON "DailyAnswer"
WHEN EXISTS (SELECT 1 FROM Couple WHERE id = OLD.coupleId)
BEGIN
  INSERT INTO SyncVersion(coupleId,module,version) VALUES(OLD.coupleId,'questions',1)
  ON CONFLICT(coupleId,module) DO UPDATE SET version = version + 1;
END;
