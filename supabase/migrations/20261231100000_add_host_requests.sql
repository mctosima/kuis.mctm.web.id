-- Accounts that ask to host, and what the admin decided. An account has one row, so asking again replaces the old request.

create table kuis.host_requests (
  user_id bigint primary key references kuis.users on delete cascade,
  name text not null, -- as typed in the request; kuis.users has the name from Google
  institution text not null,
  status text not null default 'waiting' check (status in ('waiting', 'approved', 'refused', 'revoked')),
  version integer not null default 1, -- goes up with every change, so a page that shows an older one cannot decide
  asked_at timestamptz not null default now(),
  decided_at timestamptz check ((status = 'waiting') = (decided_at is null))
);
create index on kuis.host_requests (status);

-- What the admin turns on and off for the whole site. Always one row.
create table kuis.site (
  only_row boolean primary key default true check (only_row),
  requests_open boolean not null default false -- whether accounts can ask to host
);
insert into kuis.site default values;

grant select, insert, update on kuis.host_requests to kuis_server;
grant select, update (requests_open) on kuis.site to kuis_server;
-- The server checks that only the admin does this. The admin is never a row, so no role can be raised to it here.
grant update (role) on kuis.users to kuis_server;
