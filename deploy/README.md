# Alveron VPS deployment runbook

This repository includes deployment templates. They do not deploy themselves. The production VPS must be configured by an administrator with access to its operating system, DNS, TLS, PostgreSQL and secret store.

## Resource checks first

Run:

```bash
bash scripts/vps-preflight.sh
```

The script checks Node.js, npm, Docker Compose, environment files, available disk and memory, and local service health. Warnings do not automatically stop the script, but resolve low disk or memory before running builds or backups.

The current VPS profile recorded for this project is approximately 2 vCPU, 3.6 GiB RAM and 59 GiB disk, with limited free disk space. Keep Ollama disabled on this host unless memory is increased. The optional `local-ai` Compose profile can use substantial RAM. Avoid running it alongside the API, dashboard, n8n and SearXNG on a small VPS.

## Application services

The API and dashboard run as separate Node.js services. PostgreSQL remains the application database and is configured through `ALVERON_DATABASE_URL`.

1. Place the repository at `/opt/alveron-labs`, or change the paths in the systemd unit files.
2. Create the `alveron` Linux user and group, and ensure the user can read the repository.
3. Create `/etc/alveron/api.env` and `/etc/alveron/web.env` from the corresponding example files. Set real secrets in these files only. Never commit them.
4. Confirm the PostgreSQL database exists, backups are available, and the API database URL reaches it.
5. Install dependencies and build:

```bash
cd /opt/alveron-labs/api
npm ci
npm run build

cd /opt/alveron-labs/web
npm ci
npm run build
```

6. Copy the systemd units and start the services:

```bash
sudo cp deploy/systemd/alveron-api.service /etc/systemd/system/
sudo cp deploy/systemd/alveron-web.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now alveron-api alveron-web
sudo systemctl status alveron-api alveron-web
```

The templates use `/usr/bin/npm`. Change `ExecStart` if Node.js is installed under a different path, such as an NVM installation. The API applies ordered SQL migrations at startup. Review migration logs and take a database backup before upgrades.

## Reverse proxy

Copy and adapt `deploy/nginx/alveron.conf.example`. Replace the host name and TLS certificate paths. Keep the API and dashboard bound to local/restricted interfaces behind the proxy. Do not expose the n8n editor or PostgreSQL ports publicly.

## n8n

Use the dedicated PostgreSQL instance in `n8n/compose.yaml`:

```bash
cd /opt/alveron-labs/n8n
cp .env.example .env
# Edit .env and set unique secrets and matching API tokens.
docker compose config
docker compose up -d
docker compose ps
curl -fsS http://127.0.0.1:5678/healthz
```

Set `ALVERON_API_URL` and `ALVERON_API_BASE` to an API address reachable from the n8n container. The default `host.docker.internal` mapping is configured for the Linux Docker host. Keep n8n's editor port bound to loopback and expose it only through an authenticated HTTPS reverse proxy.

Import all maintained workflows:

```bash
N8N_API_KEY='your-n8n-public-api-key' \
N8N_BASE_URL='http://127.0.0.1:5678' \
bash /opt/alveron-labs/n8n/import_workflows.sh
```

The importer creates or updates workflows by name and leaves them inactive. Review credentials, endpoint URLs, schedules, data access and rate limits before activating workflows one at a time.

## SearXNG

```bash
cd /opt/alveron-labs/research
cp .env.example .env
# Set SEARXNG_SECRET.
docker compose config
docker compose up -d searxng
curl -fsS http://127.0.0.1:8080/ >/dev/null
```

Set `ALVERON_SEARXNG_URL=http://127.0.0.1:8080` in the API environment. The SearXNG port is bound to loopback. Keep `public_instance: false` and do not expose the search service publicly.

## Release verification

Before deploying a release, require the GitHub Actions API, dashboard, PostgreSQL integration and workflow-assets jobs to pass. For a local release check, run:

```bash
bash scripts/verify-release.sh
```

That script checks API compilation and unit tests, dashboard typecheck/build, workflow JSON and shell syntax. It does not test real Gmail, Microsoft, Resend, SearXNG or n8n credentials.

After deployment, run `bash scripts/smoke-test.sh` and verify:
- `GET /api/health` returns success.
- `GET /api/ready` confirms PostgreSQL connectivity.
- The dashboard loads through HTTPS.
- API logs show all migrations applied without errors.
- n8n and its dedicated PostgreSQL database are healthy.
- SearXNG responds locally and the API can reach it.
- Email OAuth credentials and callback URLs match the public HTTPS API URL.
- A test opportunity can be discovered, reviewed, scored and drafted.
- A public contact candidate can be found and manually verified.
- Initial outreach is blocked until a human approves it and the recipient is verified.
- A test send is recorded with a real provider message ID.
- A reply stops the follow-up sequence.
- Accepted proposals create a project, milestones and timeline entries.

Do not use a real prospect for the first end-to-end test. Use a controlled test mailbox and a test company website you own.

## Backups and recovery

Back up the application PostgreSQL database, the n8n PostgreSQL database, n8n's persistent volume and the private environment files. Store backups outside the VPS and test a restore before relying on them. Keep the n8n encryption key unchanged and backed up securely. Rotate credentials if a secret is exposed.

## Production sign-off

A successful build is not production sign-off. Record the deployed commit SHA, migration version, service health, workflow activation list, provider test results, backup timestamp and restore-test result. Keep workflows inactive if credentials or end-to-end tests are incomplete.
