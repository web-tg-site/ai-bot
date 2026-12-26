-- CRM login is by emailed code only: passwords are no longer stored.
ALTER TABLE "admins" ALTER COLUMN "password" DROP NOT NULL;
UPDATE "admins" SET "password" = NULL;
