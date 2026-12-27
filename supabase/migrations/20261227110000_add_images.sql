-- Images for questions. The files are in the R2 bucket kuis-media; this table knows each of them, so that none is forgotten there.

create table kuis.images (
  key text primary key, -- the random name in the bucket; it tells nothing about the quiz
  host_id bigint references kuis.users on delete set null, -- null when login was off, or when the account is gone: the file still has to be deleted
  type text not null,
  bytes integer not null check (bytes > 0),
  width smallint not null,
  height smallint not null,
  created_at timestamptz not null default now(), -- just before the file is sent
  stored_at timestamptz -- null until the bucket has confirmed the file; such an image must not be used
);
create index on kuis.images (host_id);

grant select, insert, update (stored_at), delete on kuis.images to kuis_server;
