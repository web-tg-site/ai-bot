-- A code sent to a new address confirms the change of the owner's own email.
ALTER TABLE "admin_login_challenges" ADD COLUMN "newEmail" TEXT;
