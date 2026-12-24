-- Quizzes, and every game that is played. Questions and settings are copied into the game when it
-- opens, so editing a quiz never changes an old game.

create table kuis.quizzes (
  id bigint generated always as identity primary key,
  source text unique, -- the quiz file it came from; null for a quiz made in the app
  title text not null,
  settings jsonb not null, -- only what differs from the Khuizzz defaults
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table kuis.questions (
  id bigint generated always as identity primary key,
  quiz_id bigint not null references kuis.quizzes on delete cascade,
  position smallint not null,
  type text not null,
  text text not null,
  options jsonb not null,
  correct smallint not null, -- 1 is the first option
  explanation text not null,
  settings jsonb not null,
  unique (quiz_id, position)
);

create table kuis.games (
  id bigint generated always as identity primary key,
  quiz_id bigint references kuis.quizzes on delete set null,
  code text not null, -- free to be used again after the game
  host_token_hash bytea not null,
  title text not null,
  settings jsonb not null, -- every setting, resolved
  items jsonb not null, -- per question as played: content, warm-up or not, order of the options
  phase text not null default 'lobby',
  item smallint not null default 0, -- index into items
  locked boolean not null default false,
  progress jsonb not null default '[]', -- per item: revealed or not, and the time of each round
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  finished_at timestamptz
);
create index on kuis.games (quiz_id);

create table kuis.players (
  game_id bigint not null references kuis.games on delete cascade,
  id text not null,
  token_hash bytea not null,
  name text not null,
  score integer, -- set when the game finishes
  joined_at timestamptz not null default now(),
  primary key (game_id, id)
);

create table kuis.answers (
  game_id bigint not null,
  player_id text not null,
  item smallint not null, -- index into games.items
  round smallint not null, -- 0 is the first vote, 1 the revote
  option smallint not null, -- index in the question's own order, not as displayed
  level smallint, -- index into the confidence levels; null without betting
  took_ms integer not null,
  points integer not null, -- this round alone, before the revote rule and the multiplier
  saved_at timestamptz not null default now(),
  primary key (game_id, player_id, item, round),
  foreign key (game_id, player_id) references kuis.players on delete cascade
);

-- The Go server logs in with this role, which can use the rows but not change the tables.
-- It cannot log in until it gets a password, which is set by hand and never stored in this repo.
create role kuis_server login;
grant usage on schema kuis to kuis_server;
grant select, insert, update, delete on kuis.quizzes, kuis.questions, kuis.players to kuis_server;
grant select, insert, update on kuis.games to kuis_server;
grant select, insert on kuis.answers to kuis_server;
