-- Keep existing station assignments; route only previously unassigned menu items.
DO $$
DECLARE main_id TEXT;
BEGIN
  SELECT id INTO main_id FROM kitchen_stations
  WHERE lower(trim(name)) = 'main kitchen' ORDER BY created_at, id LIMIT 1;
  IF main_id IS NULL THEN
    main_id := 'main-kitchen-' || md5(random()::text || clock_timestamp()::text);
    INSERT INTO kitchen_stations (id, name, description, color, is_active, display_order, updated_at)
    VALUES (main_id, 'Main Kitchen', 'Default kitchen for menu items', '#f97316', true, 0, CURRENT_TIMESTAMP);
  ELSE
    UPDATE kitchen_stations SET name = 'Main Kitchen', is_active = true, updated_at = CURRENT_TIMESTAMP WHERE id = main_id;
  END IF;
  UPDATE menu_items SET kitchen_station_id = main_id WHERE kitchen_station_id IS NULL;
END $$;
