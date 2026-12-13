-- Each note belongs to one user; deleting the user deletes their notes.
-- content is nullable because Oracle stores '' as NULL. Lengths match the API validation.
--
-- Oracle commits each DDL statement, so if a later one fails the handler drops the new table and
-- the migration can be run again.

DECLARE
  l_table_created BOOLEAN := FALSE;
BEGIN
  EXECUTE IMMEDIATE q'~
    CREATE TABLE notes (
      id         NUMBER(10)          DEFAULT notes_seq.NEXTVAL NOT NULL,
      user_id    NUMBER(10)          NOT NULL
                   CONSTRAINT notes_user_fk REFERENCES users (id) ON DELETE CASCADE,
      title      VARCHAR2(100 CHAR)  NOT NULL,
      content    VARCHAR2(2000 CHAR),
      created_at TIMESTAMP           DEFAULT SYSTIMESTAMP NOT NULL,
      updated_at TIMESTAMP           DEFAULT SYSTIMESTAMP NOT NULL,
      CONSTRAINT notes_pk PRIMARY KEY (id)
    )
  ~';
  l_table_created := TRUE;

  EXECUTE IMMEDIATE 'CREATE INDEX notes_user_ix ON notes (user_id)';

  EXECUTE IMMEDIATE q'~COMMENT ON TABLE notes IS 'Notes for the Taps Notes app (taps-express)'~';
  EXECUTE IMMEDIATE q'~COMMENT ON COLUMN notes.updated_at IS 'Maintained by trigger notes_bu_trg'~';
EXCEPTION
  WHEN OTHERS THEN
    IF l_table_created THEN
      EXECUTE IMMEDIATE 'DROP TABLE notes PURGE';
    END IF;
    RAISE;
END;
/
