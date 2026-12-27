-- A host's own presets: named sets of quiz settings. A quiz gets a copy, so nothing refers to them.

create table kuis.presets (
  id bigint generated always as identity primary key,
  host_id bigint references kuis.users on delete cascade, -- null when login was off
  name text not null,
  settings jsonb not null, -- only what differs from the Khuizzz defaults
  for_new boolean not null default false, -- a new, empty quiz starts with it
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- Without login there is one host, null, so nulls count as equal.
create unique index presets_name on kuis.presets (host_id, lower(name)) nulls not distinct;
create unique index presets_for_new on kuis.presets (host_id) nulls not distinct where for_new;

grant select, insert (host_id, name, settings, for_new), update (name, settings, for_new, updated_at), delete on kuis.presets to kuis_server;
