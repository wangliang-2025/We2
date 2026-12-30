-- V1.3.4: Additive composite indexes for large-history cursor pagination and filtering
CREATE INDEX IF NOT EXISTS "Photo_coupleId_createdAt_id_idx" ON "Photo"("coupleId", "createdAt", "id");
CREATE INDEX IF NOT EXISTS "Photo_coupleId_album_createdAt_id_idx" ON "Photo"("coupleId", "album", "createdAt", "id");
CREATE INDEX IF NOT EXISTS "Diary_coupleId_createdAt_id_idx" ON "Diary"("coupleId", "createdAt", "id");
CREATE INDEX IF NOT EXISTS "Diary_coupleId_authorId_createdAt_idx" ON "Diary"("coupleId", "authorId", "createdAt");
CREATE INDEX IF NOT EXISTS "Message_coupleId_createdAt_id_idx" ON "Message"("coupleId", "createdAt", "id");
CREATE INDEX IF NOT EXISTS "Wish_coupleId_done_createdAt_idx" ON "Wish"("coupleId", "done", "createdAt");
CREATE INDEX IF NOT EXISTS "Place_coupleId_type_idx" ON "Place"("coupleId", "type");
