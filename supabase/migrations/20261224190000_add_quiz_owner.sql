-- "My quizzes": quizzes that a host made in the app.

alter table kuis.quizzes add host_id bigint references kuis.users on delete cascade; -- null for a quiz file, or when login was off
create index on kuis.quizzes (host_id);
