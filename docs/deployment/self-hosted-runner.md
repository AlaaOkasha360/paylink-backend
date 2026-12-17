# Self-hosted runner (team laptop)

The `deploy` job runs on a self-hosted runner with the labels `self-hosted`, `linux`, `paylink`. Without a running runner, the job waits in "Queued" and the rest of the pipeline is unaffected.

## One-time setup (Linux x64)

1. GitHub → repository → **Settings → Actions → Runners → New self-hosted runner** → Linux / x64.
2. Run the commands shown there in a new folder, e.g. `~/actions-runner`. During `./config.sh`, add the extra label **`paylink`** and keep the default name.
3. The user that runs the runner must be able to use Docker without sudo (`groups` must list `docker`).
4. Start it:
   - for a session: `./run.sh` (keep the terminal open), or
   - as a service that starts with the laptop: `sudo ./svc.sh install && sudo ./svc.sh start`.

## Before relying on it

- Stop any stack you started by hand in your own clone (`docker compose down`). It uses the same ports (3000, 5432, 5672, 15672, 4001–4003), and the deploy would fail on a port conflict.
- The `deploy` job only runs for pushes to `main`, never for pull requests, so unreviewed code does not run on the laptop.

## Check

```bash
docker compose -p paylink ps     # all services healthy after a deploy
curl localhost:3000/health
```
