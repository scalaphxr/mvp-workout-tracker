CREATE OR REPLACE FUNCTION archive_food_nutrition_record() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO food_nutrition_history (food_id, nutrition_record) VALUES (OLD.id, OLD.nutrition_record);
  RETURN NEW;
END;
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS foods_nutrition_history ON foods;
--> statement-breakpoint
CREATE TRIGGER foods_nutrition_history
BEFORE UPDATE OF nutrition_record ON foods
FOR EACH ROW WHEN (OLD.nutrition_record IS NOT NULL AND OLD.nutrition_record IS DISTINCT FROM NEW.nutrition_record)
EXECUTE FUNCTION archive_food_nutrition_record();
