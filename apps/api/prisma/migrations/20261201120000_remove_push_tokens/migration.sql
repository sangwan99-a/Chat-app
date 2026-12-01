DROP INDEX IF EXISTS "Device_pushToken_key";
ALTER TABLE "Device" DROP COLUMN IF EXISTS "pushToken";
ALTER TABLE "Device" DROP COLUMN IF EXISTS "pushPlatform";
ALTER TABLE "Device" DROP COLUMN IF EXISTS "pushTokenUpdatedAt";
DROP TYPE IF EXISTS "PushPlatform";
