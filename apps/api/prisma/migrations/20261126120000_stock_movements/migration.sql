ALTER TABLE "ingredients" ADD COLUMN "low_stock_at" DECIMAL(16,3);

CREATE TABLE "stock_movements" (
    "id" TEXT NOT NULL,
    "ingredient_id" TEXT NOT NULL,
    "change" DECIMAL(16,3) NOT NULL,
    "balance" DECIMAL(16,3) NOT NULL,
    "reason" TEXT NOT NULL,
    "note" TEXT,
    "batch_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "stock_movements_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "stock_movements_ingredient_id_created_at_idx" ON "stock_movements"("ingredient_id", "created_at");
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_ingredient_id_fkey" FOREIGN KEY ("ingredient_id") REFERENCES "ingredients"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- "Supper" is renamed "Dinner".
UPDATE "menu_items" SET "meal_periods" = array_replace("meal_periods", 'Supper', 'Dinner');
