#!/bin/sh
# Creates .env with random secrets, then starts NELVIS REUNION
set -eu
cd "$(dirname "$0")"
if [ ! -f .env ]; then
  alea() { od -An -N24 -tx1 /dev/urandom | tr -d ' \n'; }
  secret=$(alea)
  umask 077
  sed -e "s|^API_KEY=.*|API_KEY=$(alea)|" -e "s|^RECORDER_SECRET=.*|RECORDER_SECRET=$secret|" -e "s|^PAGES=.*|PAGES=http://127.0.0.1:8272/$secret/|" .env.example > .env
  echo "Secrets created in .env"
fi
docker compose up -d --build
echo "Ready: http://127.0.0.1:8271"
