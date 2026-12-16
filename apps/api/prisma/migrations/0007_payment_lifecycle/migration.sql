BEGIN;
ALTER TABLE "Order"
  ADD COLUMN "createdAt" TIMESTAMP(3),
  ADD COLUMN "resolvedAt" TIMESTAMP(3),
  ADD COLUMN "checkBy" TIMESTAMP(3),
  ADD COLUMN "resultAt" TIMESTAMP(3),
  ADD COLUMN "scenario" TEXT NOT NULL DEFAULT 'APPROVE';
-- Historical demo orders have no reliable purchase timestamp.
ALTER TABLE "Order" ALTER COLUMN "createdAt" SET DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "OrderItem" ALTER COLUMN "ticketId" DROP DEFAULT,
  ALTER COLUMN "ticketId" DROP NOT NULL;
CREATE UNIQUE INDEX "OrderItem_one_issued_ticket_per_seat" ON "OrderItem" ("showSeatId") WHERE "ticketId" IS NOT NULL;
CREATE INDEX "Order_status_resultAt_idx" ON "Order" ("status", "resultAt");
COMMIT;
