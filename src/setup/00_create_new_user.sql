-- One-time setup: run as SYSTEM with Run Script (F5), connected to the pluggable database
-- (e.g. ORCLPDB), not CDB$ROOT. It prompts for the names and passwords. Existing users are skipped.
--
-- Use TAPS as the schema owner and TAPS_APP as the app user: grant_app_user.sql and the example
-- .env files expect those names. Typical tablespaces: USERS and TEMP.

SET DEFINE ON
SET VERIFY OFF
SET SERVEROUTPUT ON

DECLARE
  l_schema_owner              VARCHAR2(128) := TRIM('&p_schema_owner');
  l_schema_owner_pw           VARCHAR2(128) := TRIM(q'~&p_schema_owner_password~');
  l_schema_owner_ts           VARCHAR2(128) := TRIM('&p_schema_owner_tablespace');
  l_schema_owner_temp_ts      VARCHAR2(128) := TRIM('&p_schema_owner_temp_tablespace');
  l_app_user                  VARCHAR2(128) := TRIM('&p_app_user');
  l_app_user_pw               VARCHAR2(128) := TRIM(q'~&p_app_user_password~');

  -- Checked and quoted names, safe to concatenate into DDL (128 + 2 quotes).
  l_safe_schema_owner         VARCHAR2(130);
  l_safe_schema_owner_ts      VARCHAR2(130);
  l_safe_schema_owner_temp_ts VARCHAR2(130);
  l_safe_app_user             VARCHAR2(130);

  l_schema_owner_created      BOOLEAN := FALSE;
  l_app_user_created          BOOLEAN := FALSE;

  FUNCTION safe_name (p_name IN VARCHAR2) RETURN VARCHAR2 IS
  BEGIN
    RETURN DBMS_ASSERT.ENQUOTE_NAME(DBMS_ASSERT.SIMPLE_SQL_NAME(p_name));
  END safe_name;

  PROCEDURE check_password (p_password IN VARCHAR2) IS
  BEGIN
    IF p_password IS NULL OR INSTR(p_password, '"') > 0 THEN
      RAISE_APPLICATION_ERROR(-20001, 'Passwords must not be empty or contain a double quote (").');
    END IF;
  END check_password;

  FUNCTION user_exists (p_safe_name IN VARCHAR2) RETURN BOOLEAN IS
    l_count PLS_INTEGER;
  BEGIN
    -- The dictionary stores names without the quotes.
    SELECT COUNT(*)
      INTO l_count
      FROM all_users
     WHERE username = TRIM('"' FROM p_safe_name);
    RETURN l_count > 0;
  END user_exists;

  PROCEDURE drop_user (p_safe_name IN VARCHAR2) IS
  BEGIN
    EXECUTE IMMEDIATE 'DROP USER ' || p_safe_name || ' CASCADE';
  EXCEPTION
    WHEN OTHERS THEN
      NULL; -- keep the original error, which is re-raised below
  END drop_user;
BEGIN
  l_safe_schema_owner         := safe_name(l_schema_owner);
  l_safe_schema_owner_ts      := safe_name(l_schema_owner_ts);
  l_safe_schema_owner_temp_ts := safe_name(l_schema_owner_temp_ts);
  l_safe_app_user             := safe_name(l_app_user);
  check_password(l_schema_owner_pw);
  check_password(l_app_user_pw);

  IF user_exists(l_safe_schema_owner) THEN
    DBMS_OUTPUT.PUT_LINE('Schema owner ' || l_safe_schema_owner || ' already exists; skipped.');
  ELSE
    EXECUTE IMMEDIATE 'CREATE USER ' || l_safe_schema_owner
                   || ' IDENTIFIED BY "' || l_schema_owner_pw || '"'
                   || ' DEFAULT TABLESPACE ' || l_safe_schema_owner_ts
                   || ' TEMPORARY TABLESPACE ' || l_safe_schema_owner_temp_ts
                   || ' QUOTA UNLIMITED ON ' || l_safe_schema_owner_ts;
    l_schema_owner_created := TRUE;
    EXECUTE IMMEDIATE 'GRANT CREATE SESSION, CREATE SEQUENCE, CREATE TABLE, CREATE VIEW,'
                   || ' CREATE PROCEDURE, CREATE TRIGGER, CREATE TYPE TO ' || l_safe_schema_owner;
    DBMS_OUTPUT.PUT_LINE('Created schema owner ' || l_safe_schema_owner || '.');
  END IF;

  -- The app user can only log in; grant_app_user.sql lets it EXECUTE the packages.
  IF user_exists(l_safe_app_user) THEN
    DBMS_OUTPUT.PUT_LINE('App user ' || l_safe_app_user || ' already exists; skipped.');
  ELSE
    EXECUTE IMMEDIATE 'CREATE USER ' || l_safe_app_user
                   || ' IDENTIFIED BY "' || l_app_user_pw || '"';
    l_app_user_created := TRUE;
    EXECUTE IMMEDIATE 'GRANT CREATE SESSION TO ' || l_safe_app_user;
    DBMS_OUTPUT.PUT_LINE('Created app user ' || l_safe_app_user || '.');
  END IF;
EXCEPTION
  WHEN OTHERS THEN
    -- DDL can't be rolled back: drop only the users this run created.
    IF l_app_user_created THEN
      drop_user(l_safe_app_user);
    END IF;
    IF l_schema_owner_created THEN
      drop_user(l_safe_schema_owner);
    END IF;
    RAISE;
END;
/
