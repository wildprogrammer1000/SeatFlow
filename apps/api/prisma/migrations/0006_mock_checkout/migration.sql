ALTER TABLE "Order" ADD COLUMN "paymentMethod" TEXT NOT NULL DEFAULT 'CARD';
ALTER TABLE "OrderItem" ADD COLUMN "ticketId" TEXT NOT NULL DEFAULT gen_random_uuid()::text;
CREATE UNIQUE INDEX "OrderItem_ticketId_key" ON "OrderItem"("ticketId");
