BEGIN;
ALTER TABLE "Order" ADD COLUMN provider TEXT NOT NULL DEFAULT 'MOCK',
 ADD COLUMN "paymentId" TEXT, ADD COLUMN "refundKey" TEXT,
 ADD COLUMN "refundId" TEXT, ADD COLUMN "refundRequestedAt" TIMESTAMP(3),
 ADD COLUMN "refundedAt" TIMESTAMP(3), ADD COLUMN "refundFailed" BOOLEAN NOT NULL DEFAULT false;
CREATE UNIQUE INDEX "Order_paymentId_key" ON "Order"("paymentId");
CREATE UNIQUE INDEX "Order_refundId_key" ON "Order"("refundId");
ALTER TABLE "OrderItem" ADD COLUMN "usedAt" TIMESTAMP(3), ADD COLUMN "usedBy" TEXT, ADD COLUMN "voidedAt" TIMESTAMP(3);
DROP INDEX "OrderItem_one_issued_ticket_per_seat";
CREATE UNIQUE INDEX "OrderItem_one_issued_ticket_per_seat" ON "OrderItem"("showSeatId") WHERE "ticketId" IS NOT NULL AND "voidedAt" IS NULL;
COMMIT;
