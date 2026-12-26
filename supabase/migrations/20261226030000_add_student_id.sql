-- The ID number that a quiz can ask for when players join.

alter table kuis.players add student_id text; -- as typed, so zeros and letters stay; null when not asked or left empty
