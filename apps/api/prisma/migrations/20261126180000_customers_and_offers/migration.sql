ALTER TABLE "RestaurantSetting" ADD COLUMN "whatsapp_group_link" TEXT;
ALTER TABLE "menu_items" ADD COLUMN "offer_price" DECIMAL(10,2), ADD COLUMN "offer_ends_at" TIMESTAMP(3);

CREATE TABLE "customers" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "location" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "customers_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "customers_phone_key" ON "customers"("phone");

ALTER TABLE "orders" ADD COLUMN "customer_phone" TEXT;
CREATE INDEX "orders_customer_phone_idx" ON "orders"("customer_phone");
