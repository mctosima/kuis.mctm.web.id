#!/usr/bin/env bash
# Tries kuis-update with real containers: small stand-in servers, a local registry, and its own names
# and ports. Needs Docker. Takes about a minute.
set -euo pipefail
cd "$(dirname "$0")"

t=$(mktemp -d)
registry=kuis-test-registry image=localhost:5051/kuis-server name=kuis-test
export KUIS_CONF_DIR=$t/conf KUIS_STATE_DIR=$t/state
images() { docker images --digests --format '{{.Repository}}@{{.Digest}}' | grep "^$image@sha256:" || true; }
clean() {
  docker rm -f "$registry" "$name" "$name-previous" "$name-network" >/dev/null 2>&1 || true
  images | xargs -r docker rmi -f >/dev/null 2>&1 || true
  rm -rf "$t"
}
trap clean EXIT
clean
mkdir -p "$t/conf" "$t/state" "$t/release"

docker run -d --name "$registry" -p 127.0.0.1:5051:5000 registry:3 >/dev/null
curl --retry 20 --retry-all-errors --retry-delay 1 -fsS -o /dev/null http://localhost:5051/v2/

ssh-keygen -q -t ed25519 -N '' -C test -f "$t/key"
ssh-keygen -q -t ed25519 -N '' -C test -f "$t/other-key"
echo "kuis-release namespaces=\"kuis-release\" $(cat "$t/key.pub")" >"$t/conf/allowed_signers"
echo 'KUIS_DB_URL=postgresql://not-used' >"$t/conf/server.env"
cat >"$t/conf/deploy.conf" <<EOF
RELEASE_URL=file://$t/release
IMAGE=$image
NAME=$name
PORT=3199
HEALTH_SECONDS=8
EOF

commit() { printf "$1%.0s" {1..40}; }
# build <digit> <command>: publishes a stand-in server whose commit is that digit, 40 times.
declare -A digest
build() {
  mkdir -p "$t/$1/www"
  printf '{"commit":"%s"}' "$(commit "$1")" >"$t/$1/www/version"
  printf 'FROM busybox:1.37\nCOPY www /www\nUSER 65532\nCMD %s\n' "$2" >"$t/$1/Dockerfile"
  docker build -q -t "$image:$1" "$t/$1" >/dev/null
  docker push -q "$image:$1" >/dev/null
  digest[$1]=$(docker inspect --format '{{range .RepoDigests}}{{println .}}{{end}}' "$image:$1" | grep "^$image@")
  docker rmi -f "$image:$1" >/dev/null
}
# release <digit> <released_at> [key] [image]
release() {
  printf 'released_at=%s\ncommit=%s\nimage=%s\n' "$2" "$(commit "$1")" "${4:-${digest[$1]}}" >"$t/release/release.txt"
  rm -f "$t/release/release.txt.sig"
  ssh-keygen -q -Y sign -f "${3:-$t/key}" -n kuis-release "$t/release/release.txt" 2>/dev/null
}
script=./kuis-update
update() { "$script" "$@" >"$t/log" 2>&1; }
# expect <what> <ok|fail> <digit that must be running> [--now]
expect() {
  local result=ok answer
  update "${@:4}" || result=fail
  answer=$(curl -fsS --max-time 3 http://127.0.0.1:3199/version 2>/dev/null | grep -o '[0-9a-f]\{40\}' || echo none)
  if [ "$result" != "$2" ] || [ "$answer" != "$( [ "$3" = none ] && echo none || commit "$3")" ] ||
    docker container inspect "$name-previous" >/dev/null 2>&1; then
    echo "FAILED: $1 ($result, running $answer)"
    cat "$t/log"
    exit 1
  fi
  echo "ok: $1"
}

# Like the real server, it does not start with a wrong certificate.
# shellcheck disable=SC2016
serve='[ "$(cat /supabase-ca.crt 2>/dev/null)" != wrong ] || exit 1; '
serve+="trap 'exit 0' TERM; httpd -f -p 3109 -h /www & wait"
build 1 "$serve"; build 2 "$serve"; build 3 'echo broken; exit 1'; build 4 "$serve"

now=$(date +%s)
expect 'no release yet' fail none
release 1 $((now - 1000))
expect 'a release that was approved long ago is not started' fail none
release 3 $((now + 1))
expect 'a broken first release leaves nothing behind' fail none
release 1 $((now + 2))
expect 'the first good release starts' ok 1
container=$(docker inspect -f '{{.Id}}' "$name")
expect 'nothing happens without a new release' ok 1
[ "$container" = "$(docker inspect -f '{{.Id}}' "$name")" ] || { echo 'FAILED: it restarted for nothing'; exit 1; }

release 2 $((now + 3)) "$t/other-key"
expect 'a release signed by someone else is refused' fail 1
release 2 $((now + 3))
sed -i "s/^commit=.*/commit=$(commit 4)/" "$t/release/release.txt"
expect 'a changed release is refused' fail 1
release 2 $((now + 3)) "$t/key" "localhost:5051/other@${digest[2]#*@}"
expect 'another image is refused' fail 1
release 2 $((now + 3)) "$t/key" "$image@sha256:$(printf 0%.0s {1..64})"
expect 'an image that cannot be fetched changes nothing' fail 1

mv "$t/conf/server.env" "$t/conf/server.env.off"; touch "$t/conf/server.env"
release 2 $((now + 3))
expect 'without a database address nothing starts' fail 1
mv "$t/conf/server.env.off" "$t/conf/server.env"
since=$(date +%s)
expect 'the next release replaces the old one, after an earlier try could not start' ok 2
order=$(docker events --since "$since" --until "$(date +%s)" --filter type=container --filter label=kuis.commit --filter event=die --filter event=start \
  --format '{{.Action}} {{index .Actor.Attributes "kuis.commit"}}')
[ "$(head -2 <<<"$order")" = "die $(commit 1)"$'\n'"start $(commit 2)" ] || { echo "FAILED: two servers ran at once: $order"; exit 1; }

release 3 $((now + 4))
expect 'a broken release goes back to the previous server' fail 2
expect 'a broken release is not tried again' ok 2
release 1 $((now + 3))
expect 'an older release is ignored' ok 2

docker rename "$name" "$name-previous"
docker stop -t 1 "$name-previous" >/dev/null
expect 'an update that stopped halfway is undone' ok 2
release 4 $((now + 5))
expect 'and the next release works' ok 4
# A broken release was approved last, and an old file was put back: --now must keep to what runs.
release 3 $((now + 6))
expect 'another broken release goes back' fail 4
container=$(docker inspect -f '{{.Id}}' "$name")
release 4 $((now + 7))
expect 'the same release again does not interrupt the server' ok 4
[ "$container" = "$(docker inspect -f '{{.Id}}' "$name")" ] || { echo 'FAILED: it restarted'; exit 1; }
echo 'NEW_SETTING=1' >>"$t/conf/server.env"
release 1 $((now + 2))
expect 'unless the settings changed, and someone asks for it' ok 4 --now
grep -q NEW_SETTING=1 <<<"$(docker inspect -f '{{.Config.Env}}' "$name")" || { echo 'FAILED: old settings'; exit 1; }

echo new >"$t/conf/supabase-ca.crt"
container=$(docker inspect -f '{{.Id}}' "$name")
expect 'a new certificate also starts the server again' ok 4 --now
[ "$container" != "$(docker inspect -f '{{.Id}}' "$name")" ] || { echo 'FAILED: it did not restart'; exit 1; }
echo wrong >"$t/conf/supabase-ca.crt"
expect 'a wrong certificate goes back to the old one' fail 4 --now
echo new >"$t/conf/supabase-ca.crt"
: >"$t/state/handled"
release 2 $((now + 8))
expect 'a state file that was cut off does not block releases' ok 2

docker rm -f "$name" >/dev/null
docker run -d --name "$name-network" -p 127.0.0.1:3199:3109 busybox:1.37 sleep 600 >/dev/null
echo "NETWORK=container:$name-network" >>"$t/conf/deploy.conf"
release 1 $((now + 9))
expect 'the server can use the network of another container' ok 1
[[ $(docker inspect -f '{{.HostConfig.NetworkMode}}' "$name") == container:* ]] || { echo 'FAILED: own network'; exit 1; }

docker rm -f "$name" >/dev/null
rm -r "$t/state"
release 4 $((now - 1000))
expect 'a new VM does not start an old release by itself' fail none
expect 'but it does when someone asks' ok 4 --now
[ "$(images)" = "${digest[4]}" ] || { echo "FAILED: old images are still here: $(images)"; exit 1; }
# The defaults are for the real VM, so this tries a copy with the test's values in their place.
script=$t/kuis-update
cp kuis-update "$script"
while IFS='=' read -r key value; do sed -i "s#^$key=.*#$key=$value#" "$script"; done <"$t/conf/deploy.conf"
rm "$t/conf/deploy.conf"
release 2 $((now + 10))
expect 'it works without deploy.conf' ok 2
echo 'All passed.'
