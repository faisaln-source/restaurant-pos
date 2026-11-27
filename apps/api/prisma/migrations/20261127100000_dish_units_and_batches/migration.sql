ALTER TABLE "menu_items" ADD COLUMN "stock_unit" TEXT NOT NULL DEFAULT 'plate';
ALTER TABLE "menu_items" ADD COLUMN "usual_batch" INTEGER;
ALTER TABLE "recipe_ingredients" ALTER COLUMN "per_portion" TYPE DECIMAL(16,6);
