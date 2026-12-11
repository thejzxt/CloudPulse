# CloudPulse — Cloud Infrastructure Monitoring & Incident Management Platform

CloudPulse is a full-stack cloud infrastructure monitoring, alerting, and incident management platform designed for engineering and operations teams to track service availability, observe process and container resource metrics, evaluate threshold alerts, and coordinate incident response in real time.

## Problem Statement

Modern distributed services fail in subtle ways—elevated latency, creeping memory leaks, intermittent HTTP 5xx spikes, or complete endpoint outages. Teams need a unified platform that connects **active service health probing**, **infrastructure telemetry (Prometheus & cAdvisor)**, **threshold-based alerting**, and **structured incident management** with strict **role-based access control** and **auditability**, without relying on opaque third-party SaaS tools or hardcoded mock data.

## Core Features

- **Authentication & RBAC**: Bcrypt password hashing, JWT bearer authentication, protected frontend routes, and strict backend authorization separating `ADMIN` and `OPERATOR` capabilities.
- **SSRF-Protected Service Registry**: Register HTTP/HTTPS endpoints with configurable check intervals, timeouts, and expected status codes. Outbound probes enforce protocol restrictions, block private/loopback/link-local/metadata IP ranges (IPv4 & IPv6), validate DNS resolution, pin resolved socket IPs to prevent DNS rebinding, revalidate redirects, and cap response sizes.
- **Automated Health-Check Scheduler**: Executes due service probes, stores `HealthCheck` history, computes 24h and 7d availability percentages, and tracks consecutive failures.
- **Real Infrastructure Telemetry**: Instruments the Node.js backend with `prom-client` at `/metrics`, queries Prometheus and cAdvisor when configured, persists periodic 30s `MetricSnapshot` records, and explicitly shows `"No data available"` whenever an external collector is offline.
- **Configurable Alert Engine**: Supports rules for `SERVICE_DOWN`, `RESPONSE_TIME_MS`, `CPU_PERCENT`, `MEMORY_PERCENT`, and `ERROR_RATE_PERCENT`, with fingerprint-based duplicate suppression, cooldown windows, automatic recovery resolution, acknowledgment, and manual resolution.
- **Incident Management**: Create incidents manually or directly from alerts, assign operators (Admin only), enforce valid status transitions (`OPEN` → `INVESTIGATING` → `RESOLVED` → `CLOSED`, with `RESOLVED` → `INVESTIGATING` re-open support), record resolution notes, and maintain a chronological investigation timeline.
- **Real-Time Updates & Notifications**: Authenticated Socket.IO channels push service status transitions, new alerts, metric snapshots, incident changes, and user notifications without relying exclusively on polling.
- **Audit Logging & Retention**: Records authentication events, service/rule/user/settings mutations, and incident actions, with automated hourly cleanup of expired health checks and metric snapshots.

## Technology Stack

- **Frontend**: React 18, TypeScript, Vite, Tailwind CSS, Recharts, Lucide React, React Router, TanStack Query, Socket.IO Client
- **Backend**: Node.js, Express.js, TypeScript, Socket.IO, JWT (`jsonwebtoken`), `bcryptjs`, Zod, Pino, `prom-client`
- **Database**: MySQL 8.0, Prisma ORM
- **Monitoring**: Prometheus, Grafana, cAdvisor, `/health` & `/metrics` endpoints
- **DevOps & Quality**: Docker, Docker Compose, GitHub Actions, Vitest, Supertest, React Testing Library, ESLint, Prettier

## Architecture

```mermaid
flowchart LR
    Browser["React SPA (Vite / Nginx)"] -->|REST API /api| Backend["Express API & Scheduler (Node.js + TS)"]
    Browser <-->|Socket.IO + JWT| Backend
    Backend -->|Prisma ORM| MySQL[("MySQL 8.0")]
    Backend -->|SSRF-Validated HTTP/S Probes| Targets["Monitored Endpoints"]
    Prometheus["Prometheus"] -->|Scrape /metrics| Backend
    Prometheus -->|Scrape :8080/metrics| cAdvisor["cAdvisor (Docker Stats)"]
    Backend -->|Instant PromQL / Stats| Prometheus
    Backend -->|Container Stats API| cAdvisor
    Grafana["Grafana"] -->|Datasource| Prometheus
```

For detailed subsystem explanations and engineering reports, see:
- [Architecture Overview](docs/architecture.md)
- [Database Design](docs/database-design.md)
- [API Documentation](docs/api-documentation.md)
- [AWS Deployment Guide](docs/deployment-guide.md)
- [Project Audit Report](docs/PROJECT_AUDIT_REPORT.md)
- [Final Verification Report](docs/FINAL_VERIFICATION_REPORT.md)

## Project Structure

```text
├── backend/
│   ├── prisma/                # Prisma schema, SQL migrations, and dev seed
│   ├── src/
│   │   ├── config/            # Zod-validated env config and Prisma singleton
│   │   ├── jobs/              # Scheduled health-check, metrics, and retention engine
│   │   ├── middleware/        # Auth, RBAC, Zod validation, and error handling
│   │   ├── modules/           # auth, users, services, monitoring, alerts, incidents, notifications, audit, settings
│   │   ├── monitoring/        # prom-client registry and Prometheus/cAdvisor HTTP collectors
│   │   ├── sockets/           # Authenticated Socket.IO server
│   │   └── utils/             # Logger, SSRF defense, error classes, response helpers
│   ├── tests/                 # Vitest + Supertest backend tests
│   └── Dockerfile
├── frontend/
│   ├── src/
│   │   ├── components/        # Reusable badges, modals, confirmations, pagination, states
│   │   ├── context/           # AuthContext, SocketContext, ToastContext
│   │   ├── layouts/           # Dark navy sidebar + light enterprise topbar shell
│   │   ├── pages/             # Overview, Services, Infrastructure, Alerts, Incidents, Notifications, Audit, Users, Settings
│   │   ├── routes/            # ProtectedRoute & AdminRoute guards
│   │   ├── services/          # Typed fetch API client
│   │   └── test/              # Vitest + React Testing Library specs
│   ├── nginx.conf
│   └── Dockerfile
├── monitoring/
│   ├── prometheus/            # prometheus.yml scrape config
│   └── grafana/               # Datasource provisioning & observability dashboard JSON
├── docs/                      # Architecture, DB, API, and AWS deployment guides
├── .github/workflows/ci.yml   # Lint, typecheck, test, and build verification
├── docker-compose.yml
└── .env.example
```

## Prerequisites

- **For Local Development**: Node.js 20+ (tested on Node 24.14.0), npm 10+, and MySQL Server 8.0.
- **For Full Containerized Stack**: Docker Engine / Docker Desktop with Docker Compose v2.

## Environment Configuration

1. Copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```
2. Update `DATABASE_URL`, `JWT_SECRET`, and development seed passwords (`SEED_ADMIN_PASSWORD`, `SEED_OPERATOR_PASSWORD`).
3. Never commit `.env` files or production secrets.

## Local Development Setup (Without Docker)

```bash
# 1. Backend setup
cd backend
npm install
npx prisma generate
npx prisma migrate deploy
npm run prisma:seed
npm run dev

# 2. Frontend setup (in a separate terminal)
cd frontend
npm install
npm run dev
```

### Application URLs (Local Mode)
- **Frontend UI**: `http://localhost:5173`
- **Backend API**: `http://localhost:4000/api`
- **Backend Health**: `http://localhost:4000/health`
- **Prometheus Metrics**: `http://localhost:4000/metrics`

## Docker Setup (Complete Observability Stack)

Launch MySQL, Backend, Frontend (Nginx), Prometheus, Grafana, and cAdvisor:

```bash
cp .env.example .env
docker compose up --build
```

Run the development seed inside the running backend container (optional, dev only):

```bash
docker compose exec backend npx tsx prisma/seed.ts
```

### Application URLs (Docker Compose Mode)
- **CloudPulse Web UI**: `http://localhost:3000`
- **Backend API**: `http://localhost:4000/api`
- **Prometheus**: `http://localhost:9090`
- **Grafana**: `http://localhost:3001`

Clean shutdown:
```bash
docker compose down
# To also remove persistent volumes (MySQL, Prometheus, Grafana):
docker compose down -v
```

## Testing & Verification

Run linting, TypeScript checks, automated tests, and production builds:

```bash
# Backend
cd backend
npx prisma validate
npm run lint
npm run typecheck
npm test
npm run build

# Frontend
cd frontend
npm run lint
npm run typecheck
npm test
npm run build
```

### Verification Scope on Current Build Host
- **Verified via Automated Tests & Builds**: Backend (`prisma validate`, `lint`, `typecheck`, `23` Vitest tests across `5` files covering SSRF, controlled HTTP probes, alert engine, Socket.IO auth/events, REST API/RBAC with mocked Prisma delegates, and `tsc` build) and Frontend (`lint`, `typecheck`, `8` Vitest + React Testing Library tests with mocked `fetch`, and Vite production build).
- **Not Yet Executed on Build Host (`BLOCKED` due to missing prerequisites)**: Live `MySQL80` migrations/seeding (local MySQL Windows service is stopped and requires Administrator elevation) and live `docker compose up --build` (Docker is not installed on the build host, so live Prometheus/Grafana/cAdvisor containers have not been executed here).

## Monitoring Configuration

- **Backend Prometheus Endpoint**: `GET /metrics` exposes default Node.js process metrics (`cloudpulse_process_*`), HTTP request counters/histograms (`cloudpulse_http_requests_total`, `cloudpulse_http_request_duration_seconds`, `cloudpulse_http_errors_total`, `cloudpulse_http_active_requests`), service status gauges (`cloudpulse_service_health_status`), and active alert gauges (`cloudpulse_active_alerts`).
- **Prometheus**: Configured in `monitoring/prometheus/prometheus.yml` to scrape `backend:4000/metrics` every 10s and `cadvisor:8080` every 15s.
- **Grafana**: Automatically provisions the Prometheus datasource and `monitoring/grafana/dashboards/cloudpulse-dashboard.json`.

## AWS Deployment Guide

CloudPulse is ready for AWS deployment (Amazon ECS/Fargate or EC2 + Amazon RDS for MySQL + ALB + ACM HTTPS + CloudWatch Logs) with zero AWS credential dependency for local runs. Follow the step-by-step instructions in [docs/deployment-guide.md](docs/deployment-guide.md).

## Screenshots

No static screenshots are bundled in the repository. Launch the application locally or via Docker Compose and sign in with the seeded administrator account to view the live Overview, Infrastructure, Services, Alerts, and Incidents views.

## Troubleshooting

- **`Invalid environment configuration: DATABASE_URL: Required`**: Ensure `.env` exists at the repository root (copied from `.env.example`) or inside `backend/.env`.
- **MySQL connection refused (`P1001`)**: Verify your local MySQL 8.0 service (`MySQL80` on Windows) is running and that `DATABASE_URL` credentials match an existing database (`CREATE DATABASE cloudpulse;`).
- **CORS or Socket.IO blocked in Docker vs Vite dev**: `FRONTEND_URL` supports comma-separated origins (`.env.example` defaults to `http://localhost:5173,http://localhost:3000`). Ensure the origin you open in the browser is included.
- **Health checks blocked (`Private, loopback, and link-local IP addresses are blocked`)**: SSRF protection blocks internal targets by default. Only enable `ALLOW_PRIVATE_MONITORING_TARGETS=true` for controlled local testing.
- **`No data available` on Container / Prometheus cards**: This is expected when running outside Docker Compose without Prometheus or cAdvisor running.

## Known Limitations

- **Single-node scheduler**: The in-process monitoring scheduler runs inside the backend instance; horizontal multi-replica backend scaling without leader election would duplicate scheduled checks.
- **In-app notifications only**: External email/Slack/PagerDuty delivery is not yet wired (listed under Future Improvements).
- **Host container metrics**: cAdvisor requires a Linux Docker host or Docker Desktop WSL 2 environment and is not available when running Node.js directly on Windows without Docker.

## Future Improvements

- Multi-region probe workers using a distributed queue (e.g., Redis/BullMQ) for geographically distributed availability checks.
- External notification channels (Slack webhooks, PagerDuty, and SMTP/SES email dispatch) integrated into the existing `notifications` service.
- OIDC / SAML single sign-on support for enterprise identity providers.
