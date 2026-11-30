CREATE TYPE "PushPlatform" AS ENUM ('ANDROID', 'IOS', 'WEB');
ALTER TABLE "Device" ADD COLUMN "pushToken" TEXT;
ALTER TABLE "Device" ADD COLUMN "pushPlatform" "PushPlatform";
ALTER TABLE "Device" ADD COLUMN "pushTokenUpdatedAt" TIMESTAMP(3);
CREATE UNIQUE INDEX "Device_pushToken_key" ON "Device"("pushToken");
