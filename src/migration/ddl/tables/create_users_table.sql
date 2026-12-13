-- App accounts. Only a salted scrypt hash is stored, computed by the Express backend.
-- users_email_lower_ck: emails are lowercase, so "A@x.com" and "a@x.com" are the same account.
--
-- Oracle commits each DDL statement, so if a later one fails the handler drops the new table and
-- the migration can be run again.

DECLARE
  l_table_created BOOLEAN := FALSE;
BEGIN
  EXECUTE IMMEDIATE q'~
    CREATE TABLE users (
      id            NUMBER(10)          DEFAULT users_seq.NEXTVAL NOT NULL,
      email         VARCHAR2(254 CHAR)  NOT NULL,
      password_hash VARCHAR2(255 CHAR)  NOT NULL,
      created_at    TIMESTAMP           DEFAULT SYSTIMESTAMP NOT NULL,
      CONSTRAINT users_pk             PRIMARY KEY (id),
      CONSTRAINT users_email_uk       UNIQUE (email),
      CONSTRAINT users_email_lower_ck CHECK (email = LOWER(email))
    )
  ~';
  l_table_created := TRUE;

  EXECUTE IMMEDIATE q'~COMMENT ON TABLE users IS 'Accounts for the Taps Notes app (taps-express)'~';
  EXECUTE IMMEDIATE q'~COMMENT ON COLUMN users.password_hash IS 'scrypt hash with salt; never the plain password'~';
EXCEPTION
  WHEN OTHERS THEN
    IF l_table_created THEN
      EXECUTE IMMEDIATE 'DROP TABLE users PURGE';
    END IF;
    RAISE;
END;
/
