# node-swarm-starter

A small Node.js + MongoDB service behind nginx, deployed as a Docker Swarm stack.

The app itself is deliberately boring (a notes API). The point of the repo is the deployment around it: the parts that tend to break once a service runs in a real Swarm cluster, and how this setup handles them. It's a standalone, cleaned-up version of patterns I use day to day; no company code is involved.

## What's in it

```
api/            Node.js (Express 5) service, Dockerfile, unit tests
nginx/          Reverse proxy config, mounted as a Swarm config
stack.yml       Swarm stack: nginx, api (2 replicas), mongo
scripts/        deploy.sh for a single-node swarm
.github/        CI: tests, dependency audit, image build, stack validation
azure-pipelines.yml   The same pipeline for Azure DevOps
```

## Run it

You need Docker with Swarm mode enabled.

```bash
docker swarm init          # once, if this machine isn't in a swarm yet
bash scripts/deploy.sh demo   # builds the api image and deploys the stack

docker stack ps demo       # wait until all tasks are Running
curl http://localhost:8080/
curl -X POST http://localhost:8080/notes -H 'content-type: application/json' -d '{"text":"hello"}'
curl http://localhost:8080/notes
```

Call `/` a few times and `servedBy` changes between the two api replicas.

Remove it with `docker stack rm demo`. The mongo volume and the secret are kept; delete them with `docker volume rm demo_mongo_data` and `docker secret rm mongo_root_password`.

## Decisions worth explaining

**Secrets as files, not environment variables.** The Mongo password is a Swarm secret, mounted at `/run/secrets/mongo_root_password`. The api reads any setting `X` from the file in `X_FILE` if it's set (same convention as the official mongo image). Generated passwords can contain `/`, `+` and `=`, so the connection string URL-encodes them; there's a test for that because it's an easy way to lose an afternoon.

**The api doesn't wait for Mongo at startup.** Swarm has no `depends_on`, so the api regularly starts before the database is ready. If it crashed on a failed connect, it would use up its restart attempts during a normal deploy. Instead it starts, `/health` returns 503 until Mongo answers, and Swarm doesn't route traffic to it until then.

**Rolling updates that roll themselves back.** `update_config` uses `order: start-first`: the new task has to pass its health check before the old one is stopped, one replica at a time. If the new version never gets healthy, `failure_action: rollback` puts the previous version back without anyone touching it.

**Graceful shutdown.** On SIGTERM the api fails its health check, stops accepting connections, lets in-flight requests finish and closes the Mongo pool. `stop_grace_period` (20s) is set longer than the app's own 15s forced exit, so Swarm doesn't SIGKILL it halfway.

**Mongo is pinned to one node.** A named volume lives on a single node. Without the `node.labels.mongo == true` constraint, Swarm could reschedule the database onto a node with an empty disk, and it would come up looking like all the data was gone. `deploy.sh` adds the label to the current node.

**The backend network is internal.** Only the api is on both networks. Mongo has no route in or out except from the api.

**nginx resolves the api at request time.** With a fixed `upstream`, nginx refuses to start if `api` can't be resolved yet. Resolving through a variable and Docker's DNS (`127.0.0.11`) avoids that.

**Swarm configs are immutable.** Editing `nginx/default.conf` and redeploying fails with `only updates to Labels are allowed`. The config name includes a version, so bump it: `NGINX_CONF_VERSION=v2 docker stack deploy -c stack.yml demo`.

## Not covered here

- Mongo runs as a single instance with the root user. In production you'd want a replica set and an application user with only the permissions it needs.
- On a multi-node swarm, push the image to a registry and set `API_IMAGE`; a locally built image only exists on the node that built it.
- TLS termination, log shipping and metrics are left out to keep the stack readable.

## License

MIT
