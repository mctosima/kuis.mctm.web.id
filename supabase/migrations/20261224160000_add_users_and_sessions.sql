-- People who log in with Google, and their login sessions.

create table kuis.users (
  id bigint generated always as identity primary key,
  google_sub text not null unique, -- Google's own number for the account; an email address can change
  email text not null,
  name text not null,
  role text not null default 'player' check (role in ('player', 'host')), -- the admin is ADMIN_EMAIL on the server, never a row here
  created_at timestamptz not null default now(),
  last_login_at timestamptz not null default now()
);

create table kuis.sessions (
  token_hash bytea primary key, -- whoever reads this table cannot use the session
  user_id bigint not null references kuis.users on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index on kuis.sessions (user_id);
create index on kuis.sessions (expires_at);

alter table kuis.games add host_id bigint references kuis.users on delete set null; -- null when login was off
create index on kuis.games (host_id);

-- The server cannot make anyone a host yet; host requests (K-013) will need that right.
grant select, insert (google_sub, email, name), update (email, name, last_login_at) on kuis.users to kuis_server;
grant select, insert, delete on kuis.sessions to kuis_server;
