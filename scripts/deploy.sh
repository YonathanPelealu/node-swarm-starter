#!/usr/bin/env bash
# Deploys the stack to a single-node Swarm (e.g. your laptop).
# Usage: ./scripts/deploy.sh [stack-name]
set -euo pipefail

STACK="${1:-demo}"
cd "$(dirname "$0")/.."

if [ "$(docker info --format '{{.Swarm.LocalNodeState}}')" != "active" ]; then
  echo "This node is not part of a swarm. Run 'docker swarm init' first." >&2
  exit 1
fi

if ! docker secret inspect mongo_root_password >/dev/null 2>&1; then
  echo "Creating secret mongo_root_password"
  openssl rand -base64 24 | tr -d '\n' | docker secret create mongo_root_password - >/dev/null
fi

# mongo is pinned to nodes with this label (see stack.yml).
docker node update --label-add mongo=true "$(docker info --format '{{.Swarm.NodeID}}')" >/dev/null

# On a single node a locally built image is enough. On a multi-node swarm,
# push it to a registry and set API_IMAGE instead.
docker build -t node-swarm-starter-api:latest ./api

docker stack deploy --compose-file stack.yml "$STACK"

echo
echo "Deployed. Check status with:  docker stack ps $STACK"
echo "Then try:                      curl http://localhost:8080/"
