CREATE TABLE "RestaurantSetting" (
  "id" TEXT NOT NULL DEFAULT 'restaurant',
  "restaurantName" TEXT NOT NULL DEFAULT 'RestoPOS',
  "taxRate" DECIMAL(5,2) NOT NULL DEFAULT 5,
  "autoConfirmOrders" BOOLEAN NOT NULL DEFAULT false,
  CONSTRAINT "RestaurantSetting_pkey" PRIMARY KEY ("id")
);
