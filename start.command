#!/bin/zsh
# Double-click to run the Khuizzz prototype on this Mac. Close the window to stop it.
set -e
cd "$(dirname "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if curl -s -o /dev/null http://localhost:3109/host; then
  open http://localhost:3109/host
  exit 0
fi
[ -d web/node_modules ] || (cd web && npm ci)
(cd web && npm run build)
cd server
go build -o ../bin/kuis .
(sleep 1 && open http://localhost:3109/host) &
exec ../bin/kuis
