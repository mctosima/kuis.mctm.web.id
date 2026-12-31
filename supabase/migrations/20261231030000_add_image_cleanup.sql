-- Images that no quiz and no game uses anymore are deleted after a while.

alter table kuis.images add unused_since timestamptz; -- when the server first saw that nothing uses it; null while something does

grant update (unused_since) on kuis.images to kuis_server;
