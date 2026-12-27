-- A question can have one image. The database itself refuses one that it does not know, and keeps an image from being deleted while a question has it.

alter table kuis.questions add column image text references kuis.images; -- its key; the server also checks stored_at
create index on kuis.questions (image) where image is not null;
