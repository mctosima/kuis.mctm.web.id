-- Every Kuis table lives in this schema, never in "public". Supabase serves "public" to browsers
-- through its Data API; this schema is reachable only by the Go server.
create schema kuis;

comment on schema kuis is 'Kuis tables. Server only: do not expose it in the Data API or grant it to anon or authenticated.';
