ALTER TABLE "orders" ADD COLUMN "seat_numbers" INTEGER[] NOT NULL DEFAULT ARRAY[]::INTEGER[];
UPDATE "orders" AS o SET "seat_numbers" = (
  SELECT COALESCE(array_agg(DISTINCT i."seat_number"), ARRAY[]::INTEGER[])
  FROM "order_items" AS i WHERE i."order_id" = o."id" AND i."seat_number" IS NOT NULL AND i."is_paid" = false AND i."status" <> 'CANCELLED'
);
-- Repair old active orders only where a completed payment already covers the
-- entire bill. A receipt alone is not proof of payment.
WITH repaired AS (
  UPDATE "orders" AS o SET "status" = 'COMPLETED', "updated_at" = NOW()
  FROM "payments" AS p WHERE p."order_id" = o."id" AND p."status" = 'COMPLETED'
  AND p."amount" - p."tip" >= o."total_amount"
  AND o."status" NOT IN ('COMPLETED', 'CANCELLED', 'VOIDED')
  RETURNING o."id", o."table_id", p."created_at" AS paid_time
), marked AS (
  UPDATE "order_items" AS i SET "is_paid" = true, "paid_at" = COALESCE(i."paid_at", r.paid_time), "updated_at" = NOW()
  FROM repaired AS r WHERE i."order_id" = r."id" AND i."status" <> 'CANCELLED'
  RETURNING i."id"
)
UPDATE "tables" AS t SET "status" = 'AVAILABLE', "updated_at" = NOW()
WHERE t."status" = 'OCCUPIED' AND t."id" IN (SELECT "table_id" FROM repaired)
AND NOT EXISTS (SELECT 1 FROM "orders" AS o WHERE o."table_id" = t."id"
  AND o."status" NOT IN ('COMPLETED', 'CANCELLED', 'VOIDED') AND o."id" NOT IN (SELECT "id" FROM repaired));
