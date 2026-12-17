# Local deployment and rollback

The `deploy` job in `.github/workflows/ci.yml` runs on every push to `main`, on a self-hosted GitHub Actions runner on the team laptop (setup: [self-hosted-runner.md](self-hosted-runner.md)). It calls `scripts/deploy.sh`.

## What a deployment does

1. Tags the image that is running now as `paylink-app:previous`.
2. `docker compose build`, then `docker compose up -d --wait --wait-timeout 120`. Compose waits until every container is healthy: PostgreSQL (`pg_isready`), RabbitMQ (`rabbitmq-diagnostics ping`), the three mock billers (`GET /health`) and the app (`GET /health`, which checks the database and the broker).
3. Calls `GET http://localhost:3000/health` from the host.
4. On success, also tags the image with the commit (`paylink-app:<short sha>`), so every deployed version can be restored later.

The stack runs as compose project `paylink` (containers `paylink-app-1`, `paylink-db-1`, …). Data lives in the named volumes `paylink_postgres_data` and `paylink_rabbitmq_data`, so it survives redeployments and rollbacks.

## Automatic rollback

If step 2 or 3 fails, the script prints the last 50 app log lines, puts `paylink-app:previous` back as `paylink-app:latest`, restarts only the app container from it (`--no-build`), and fails the job. The pipeline turns red while the previous version keeps serving.

Tested on 16 Dec 2026 by deploying a build whose `main.ts` threw on startup: the health wait failed, the app was restored to the previous image, and `/health` returned `ok` again.

## Manual rollback

From the repository folder on the laptop:

```bash
./scripts/rollback.sh            # back to the version before the last deploy
./scripts/rollback.sh 1e4e4b0    # back to the image of any earlier deployed commit
docker images paylink-app        # list the versions you can roll back to
```

If the images are gone (for example after `docker image prune -a`), redeploy an older commit instead:

```bash
git checkout <good commit or tag, e.g. phase-1>
./scripts/deploy.sh
git checkout main
```

## Limits (stated honestly)

- Only the **app** image is rolled back. Mock billers, PostgreSQL and RabbitMQ keep their current versions.
- **Database migrations are not rolled back.** A release that changes the schema must keep the previous app version working (additive migrations only), or the database must be restored from a backup.
- The deployed stack uses the demo credentials from `.env.example`. That's acceptable for a local demo, not for production.
