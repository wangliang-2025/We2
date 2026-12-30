-- V1.5.0: Per-user home layout and review album selections
CREATE TABLE "HomeLayout" (
    "userId" TEXT NOT NULL,
    "coupleId" TEXT NOT NULL,
    "order" TEXT NOT NULL,
    "hidden" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updatedAt" DATETIME NOT NULL,
    PRIMARY KEY ("userId", "coupleId"),
    CONSTRAINT "HomeLayout_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "HomeLayout_coupleId_fkey" FOREIGN KEY ("coupleId") REFERENCES "Couple" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "ReviewAlbum" (
    "userId" TEXT NOT NULL,
    "coupleId" TEXT NOT NULL,
    "periodKey" TEXT NOT NULL,
    "coverPhotoId" TEXT,
    "photoIds" TEXT NOT NULL,
    "updatedAt" DATETIME NOT NULL,
    PRIMARY KEY ("userId", "coupleId", "periodKey"),
    CONSTRAINT "ReviewAlbum_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ReviewAlbum_coupleId_fkey" FOREIGN KEY ("coupleId") REFERENCES "Couple" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
