-- Old unpaid invoices leave the CRM and its statistics. The rows stay, so a
-- late payment of such an invoice is still credited and shows up again.
ALTER TABLE "payments" ADD COLUMN "hiddenAt" TIMESTAMP(3);
UPDATE "payments" SET "hiddenAt" = NOW() WHERE "status" <> 'PAID';
