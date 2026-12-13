-- Keeps notes.updated_at current on every UPDATE.

CREATE OR REPLACE TRIGGER notes_bu_trg
  BEFORE UPDATE ON notes
  FOR EACH ROW
BEGIN
  :NEW.updated_at := SYSTIMESTAMP;
END notes_bu_trg;
/
