-- Callback (runs after every migrate): TAPS_APP may only EXECUTE the two packages, never touch
-- the tables directly. The packages run with the owner's rights (AUTHID DEFINER).
-- Re-running is harmless, and it restores the grants after db:reset re-creates the packages.

declare
   c_app_user constant varchar2(30) := 'TAPS_APP';
   l_exists   pls_integer;
begin
   select count(*) into l_exists from all_users where username = c_app_user;
   if l_exists = 0 then
      raise_application_error(
         -20010,
         c_app_user || ' does not exist. Run src/setup/00_create_new_user.sql as SYSTEM, then migrate again.'
      );
   end if;

   execute immediate 'GRANT EXECUTE ON notes_pkg TO ' || c_app_user;
   execute immediate 'GRANT EXECUTE ON users_pkg TO ' || c_app_user;
end;
/
