-- Body of notes_pkg (see notes_pkg_1_spec.sql).

CREATE OR REPLACE PACKAGE BODY notes_pkg AS

  -- Private: not in the spec.
  PROCEDURE raise_not_found (p_id IN notes.id%TYPE) IS
  BEGIN
    RAISE_APPLICATION_ERROR(-20404, 'Note ' || p_id || ' not found');
  END raise_not_found;

  PROCEDURE list_notes (
    p_user_id IN  notes.user_id%TYPE,
    p_notes   OUT SYS_REFCURSOR
  ) IS
  BEGIN
    OPEN p_notes FOR
      SELECT id, title, content, created_at, updated_at
        FROM notes
       WHERE user_id = p_user_id
       ORDER BY id DESC;
  END list_notes;

  PROCEDURE get_note (
    p_user_id IN  notes.user_id%TYPE,
    p_id      IN  notes.id%TYPE,
    p_note    OUT SYS_REFCURSOR
  ) IS
    l_count PLS_INTEGER;
  BEGIN
    SELECT COUNT(*) INTO l_count
      FROM notes
     WHERE id = p_id
       AND user_id = p_user_id;

    IF l_count = 0 THEN
      raise_not_found(p_id);
    END IF;

    OPEN p_note FOR
      SELECT id, title, content, created_at, updated_at
        FROM notes
       WHERE id = p_id
         AND user_id = p_user_id;
  END get_note;

  PROCEDURE create_note (
    p_user_id IN  notes.user_id%TYPE,
    p_title   IN  notes.title%TYPE,
    p_content IN  notes.content%TYPE,
    p_id      OUT notes.id%TYPE
  ) IS
  BEGIN
    -- id comes from the column DEFAULT (notes_seq.NEXTVAL).
    INSERT INTO notes (user_id, title, content)
    VALUES (p_user_id, TRIM(p_title), TRIM(p_content))
    RETURNING id INTO p_id;
  END create_note;

  PROCEDURE update_note (
    p_user_id IN notes.user_id%TYPE,
    p_id      IN notes.id%TYPE,
    p_title   IN notes.title%TYPE,
    p_content IN notes.content%TYPE
  ) IS
  BEGIN
    -- updated_at is set by the notes_bu_trg trigger.
    UPDATE notes
       SET title   = TRIM(p_title),
           content = TRIM(p_content)
     WHERE id = p_id
       AND user_id = p_user_id;

    IF SQL%ROWCOUNT = 0 THEN
      raise_not_found(p_id);
    END IF;
  END update_note;

  PROCEDURE delete_note (
    p_user_id IN notes.user_id%TYPE,
    p_id      IN notes.id%TYPE
  ) IS
  BEGIN
    DELETE FROM notes
     WHERE id = p_id
       AND user_id = p_user_id;

    IF SQL%ROWCOUNT = 0 THEN
      raise_not_found(p_id);
    END IF;
  END delete_note;

END notes_pkg;
/
