BEGIN;
-- Preserve user IDs and references. Existing demo logins become guest, guest2, host and staff.
ALTER TABLE "User" RENAME COLUMN "email" TO "username";
ALTER INDEX "User_email_key" RENAME TO "User_username_key";
UPDATE "User" SET "username" = lower(split_part("username",'@',1));
ALTER TABLE "User" ADD CONSTRAINT username_format CHECK ("username" ~ '^[a-z0-9_]{3,24}$');
COMMIT;
