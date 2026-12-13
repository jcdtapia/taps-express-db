-- Public API for accounts; the Express backend calls only these procedures.
-- Passwords are hashed in Express (scrypt); emails arrive lowercase (users_email_lower_ck).
-- The procedures do not commit: the caller does (Express uses autoCommit).

CREATE OR REPLACE PACKAGE users_pkg AS

  -- Raised when registering an email that already has an account. Express maps it to 409.
  e_email_taken EXCEPTION;
  PRAGMA EXCEPTION_INIT(e_email_taken, -20409);

  -- Raised when a user id does not exist. Express maps it to 401 (the session is stale).
  e_user_not_found EXCEPTION;
  PRAGMA EXCEPTION_INIT(e_user_not_found, -20404);

  PROCEDURE create_user (
    p_email         IN  users.email%TYPE,
    p_password_hash IN  users.password_hash%TYPE,
    p_id            OUT users.id%TYPE
  );

  PROCEDURE find_by_email (
    p_email IN  users.email%TYPE,
    p_user  OUT SYS_REFCURSOR
  );

  PROCEDURE get_user (
    p_id   IN  users.id%TYPE,
    p_user OUT SYS_REFCURSOR
  );

END users_pkg;
/
