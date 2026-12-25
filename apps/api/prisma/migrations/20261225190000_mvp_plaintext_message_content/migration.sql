-- The MVP stores server-readable message text in a dedicated column.
-- Keep the legacy ciphertext byte column for existing pre-MVP rows.
ALTER TABLE "Message" ADD COLUMN "content" TEXT;
