-- Safety checks after the migrations. Any row returned here is a mistake.
select 'table in public, visible to browsers: ' || tablename as problem from pg_tables where schemaname = 'public'
union all
select 'schema kuis is open to ' || rolname from pg_roles
where rolname in ('anon', 'authenticated') and has_schema_privilege(rolname, 'kuis', 'usage')
union all
select 'kuis_server has too many rights' from pg_roles
where rolname = 'kuis_server'
  and (rolsuper or rolcreaterole or rolcreatedb or rolbypassrls or has_schema_privilege(rolname, 'kuis', 'create'))
union all
select 'kuis_server owns ' || tablename from pg_tables where tableowner = 'kuis_server';
