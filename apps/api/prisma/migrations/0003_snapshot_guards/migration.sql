-- Do not allow a delete + reinsert to bypass the price lock.
CREATE TRIGGER keep_show_inventory BEFORE DELETE ON "ShowSeat"
FOR EACH ROW EXECUTE FUNCTION reject_snapshot_change();

-- Serialize draft edits with publishing, including moves between two drafts.
CREATE OR REPLACE FUNCTION guard_layout_seat() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  layout RECORD;
BEGIN
  FOR layout IN SELECT "publishedAt" FROM "LayoutVersion"
    WHERE id IN (OLD."layoutId", NEW."layoutId") ORDER BY id FOR UPDATE
  LOOP
    IF layout."publishedAt" IS NOT NULL THEN
      RAISE EXCEPTION 'Published seating plan is immutable';
    END IF;
  END LOOP;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;

CREATE FUNCTION require_published_layout() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "LayoutVersion" WHERE id = NEW."layoutId" AND "publishedAt" IS NOT NULL) THEN
    RAISE EXCEPTION 'Showtime requires a published layout';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER check_published_layout BEFORE INSERT ON "Showtime"
FOR EACH ROW EXECUTE FUNCTION require_published_layout();
