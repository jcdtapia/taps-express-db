-- Body of users_pkg (see users_pkg_1_spec.sql).

CREATE OR REPLACE PACKAGE BODY users_pkg AS

  -- All-or-nothing: the user row and their welcome notes, or neither.
  PROCEDURE create_user (
    p_email         IN  users.email%TYPE,
    p_password_hash IN  users.password_hash%TYPE,
    p_id            OUT users.id%TYPE
  ) IS
    l_note_id notes.id%TYPE;
  BEGIN
    SAVEPOINT before_create_user;

    INSERT INTO users (email, password_hash)
    VALUES (p_email, p_password_hash)
    RETURNING id INTO p_id;

    -- Welcome notes for the new account.
    notes_pkg.create_note(p_id, 'Welcome', 'Your first note. Only you can see your notes.', l_note_id);
    notes_pkg.create_note(p_id, 'Layers', 'Route -> Controller -> Service -> Repository -> notes_pkg (PL/SQL).', l_note_id);
    notes_pkg.create_note(p_id, 'Special files', 'layout, template, error, loading, not-found, page.', l_note_id);
  EXCEPTION
    WHEN DUP_VAL_ON_INDEX THEN
      ROLLBACK TO SAVEPOINT before_create_user;
      RAISE_APPLICATION_ERROR(-20409, 'Email already registered');
    WHEN OTHERS THEN
      ROLLBACK TO SAVEPOINT before_create_user;
      RAISE;
  END create_user;

  PROCEDURE find_by_email (
    p_email IN  users.email%TYPE,
    p_user  OUT SYS_REFCURSOR
  ) IS
  BEGIN
    OPEN p_user FOR
      SELECT id, email, password_hash
        FROM users
       WHERE email = p_email;
  END find_by_email;

  PROCEDURE get_user (
    p_id   IN  users.id%TYPE,
    p_user OUT SYS_REFCURSOR
  ) IS
    l_count PLS_INTEGER;
  BEGIN
    SELECT COUNT(*) INTO l_count FROM users WHERE id = p_id;

    IF l_count = 0 THEN
      RAISE_APPLICATION_ERROR(-20404, 'User ' || p_id || ' not found');
    END IF;

    OPEN p_user FOR
      SELECT id, email, created_at
        FROM users
       WHERE id = p_id;
  END get_user;

END users_pkg;
/
