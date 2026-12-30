-- V1.4.1: Shared calendar events, per-user event reminders, mood reactions, and optional wish dueDate
ALTER TABLE "Wish" ADD COLUMN "dueDate" TEXT;

CREATE TABLE "CalendarEvent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "coupleId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "allDay" BOOLEAN NOT NULL DEFAULT true,
    "eventDate" TEXT NOT NULL,
    "startAt" DATETIME,
    "timezone" TEXT,
    "location" TEXT,
    "notes" TEXT,
    "status" TEXT NOT NULL DEFAULT 'active',
    "wishId" TEXT,
    "placeId" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "CalendarEvent_coupleId_fkey" FOREIGN KEY ("coupleId") REFERENCES "Couple" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "EventReminderPref" (
    "userId" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "coupleId" TEXT NOT NULL,
    "offsets" TEXT NOT NULL,
    "updatedAt" DATETIME NOT NULL,
    PRIMARY KEY ("userId", "eventId"),
    CONSTRAINT "EventReminderPref_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "EventReminderPref_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "CalendarEvent" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "MoodReaction" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "coupleId" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "targetUserId" TEXT NOT NULL,
    "senderId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "clientOpId" TEXT NOT NULL,
    "messageId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MoodReaction_coupleId_fkey" FOREIGN KEY ("coupleId") REFERENCES "Couple" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "CalendarEvent_coupleId_eventDate_idx" ON "CalendarEvent"("coupleId", "eventDate");
CREATE INDEX "CalendarEvent_coupleId_kind_status_eventDate_idx" ON "CalendarEvent"("coupleId", "kind", "status", "eventDate");
CREATE INDEX "EventReminderPref_coupleId_eventId_idx" ON "EventReminderPref"("coupleId", "eventId");
CREATE UNIQUE INDEX "MoodReaction_coupleId_senderId_clientOpId_key" ON "MoodReaction"("coupleId", "senderId", "clientOpId");
CREATE INDEX "MoodReaction_coupleId_date_idx" ON "MoodReaction"("coupleId", "date");
CREATE INDEX "MoodReaction_coupleId_targetUserId_date_idx" ON "MoodReaction"("coupleId", "targetUserId", "date");

CREATE TRIGGER sync_CalendarEvent_INSERT AFTER INSERT ON "CalendarEvent"
WHEN EXISTS (SELECT 1 FROM Couple WHERE id = NEW.coupleId)
BEGIN
  INSERT INTO SyncVersion(coupleId,module,version) VALUES(NEW.coupleId,'calendar',1)
  ON CONFLICT(coupleId,module) DO UPDATE SET version = version + 1;
END;

CREATE TRIGGER sync_CalendarEvent_UPDATE AFTER UPDATE ON "CalendarEvent"
WHEN EXISTS (SELECT 1 FROM Couple WHERE id = NEW.coupleId)
BEGIN
  INSERT INTO SyncVersion(coupleId,module,version) VALUES(NEW.coupleId,'calendar',1)
  ON CONFLICT(coupleId,module) DO UPDATE SET version = version + 1;
END;

CREATE TRIGGER sync_CalendarEvent_DELETE AFTER DELETE ON "CalendarEvent"
WHEN EXISTS (SELECT 1 FROM Couple WHERE id = OLD.coupleId)
BEGIN
  INSERT INTO SyncVersion(coupleId,module,version) VALUES(OLD.coupleId,'calendar',1)
  ON CONFLICT(coupleId,module) DO UPDATE SET version = version + 1;
END;

CREATE TRIGGER sync_MoodReaction_INSERT AFTER INSERT ON "MoodReaction"
WHEN EXISTS (SELECT 1 FROM Couple WHERE id = NEW.coupleId)
BEGIN
  INSERT INTO SyncVersion(coupleId,module,version) VALUES(NEW.coupleId,'moods',1)
  ON CONFLICT(coupleId,module) DO UPDATE SET version = version + 1;
END;

CREATE TRIGGER sync_MoodReaction_DELETE AFTER DELETE ON "MoodReaction"
WHEN EXISTS (SELECT 1 FROM Couple WHERE id = OLD.coupleId)
BEGIN
  INSERT INTO SyncVersion(coupleId,module,version) VALUES(OLD.coupleId,'moods',1)
  ON CONFLICT(coupleId,module) DO UPDATE SET version = version + 1;
END;
