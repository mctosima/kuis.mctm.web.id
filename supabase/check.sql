-- Safety checks after the migrations. Any row returned here is a mistake.
select 'table in public, visible to browsers: ' || tablename as problem from pg_tables where schemaname = 'public'
union all
select 'schema kuis is open to ' || rolname from pg_roles
where rolname in ('anon', 'authenticated') and has_schema_privilege(rolname, 'kuis', 'usage');
