CREATE OR REPLACE FUNCTION enforce_category_commission_rate_ceiling()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW."commissionRate" < 0 OR NEW."commissionRate" > 84.74 THEN
    RAISE EXCEPTION 'Category commission rate must be between 0 and 84.74 percent.'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "Category_commission_rate_ceiling"
BEFORE INSERT OR UPDATE OF "commissionRate" ON "Category"
FOR EACH ROW
EXECUTE FUNCTION enforce_category_commission_rate_ceiling();
