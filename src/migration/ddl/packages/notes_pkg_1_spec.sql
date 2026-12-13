-- Public API for notes; the Express backend calls only these procedures.
-- Every procedure only touches rows of p_user_id. Another user's note behaves like a missing one
-- (ORA-20404). The procedures do not commit: the caller does (Express uses autoCommit).

CREATE OR REPLACE PACKAGE notes_pkg AS

  -- Raised when a note id does not exist (or belongs to someone else). Express maps it to 404.
  e_note_not_found EXCEPTION;
  PRAGMA EXCEPTION_INIT(e_note_not_found, -20404);

  PROCEDURE list_notes (
    p_user_id IN  notes.user_id%TYPE,
    p_notes   OUT SYS_REFCURSOR
  );

  PROCEDURE get_note (
    p_user_id IN  notes.user_id%TYPE,
    p_id      IN  notes.id%TYPE,
    p_note    OUT SYS_REFCURSOR
  );

  PROCEDURE create_note (
    p_user_id IN  notes.user_id%TYPE,
    p_title   IN  notes.title%TYPE,
    p_content IN  notes.content%TYPE,
    p_id      OUT notes.id%TYPE
  );

  PROCEDURE update_note (
    p_user_id IN notes.user_id%TYPE,
    p_id      IN notes.id%TYPE,
    p_title   IN notes.title%TYPE,
    p_content IN notes.content%TYPE
  );

  PROCEDURE delete_note (
    p_user_id IN notes.user_id%TYPE,
    p_id      IN notes.id%TYPE
  );

END notes_pkg;
/
