-- The image of a question. The key is that of kuis.images; the server checks that it belongs to the host.

alter table kuis.questions add image text; -- null for a question without one
