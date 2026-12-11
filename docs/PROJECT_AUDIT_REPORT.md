# CloudPulse — Initial Project Audit Report

**Audit Date:** 2026-12-11  
**Scope:** Complete codebase inspection (`frontend/`, `backend/`, `prisma/`, `monitoring/`, `docker-compose.yml`, `.github/workflows/ci.yml`, `.env.example`, `docs/`, `README.md`)

---

## 1. Environment & Prerequisite Status at Audit Start

| Prerequisite | Status on Audit Host | Impact |
| --- | --- | --- |
| Node.js (`v24.14.0`) & npm (`11.9.0`) | Installed (`E:\node.exe`, `E:\npm.cmd`) | Backend & frontend builds and Vitest suites run locally |
| MySQL Server 8.0 (`MySQL80`) | Installed, Windows service `Stopped` (requires Administrator elevation to start) | Live MySQL migration/seed/DB CRUD tests are `BLOCKED` unless service is started |
| Docker / Docker Compose | Not installed (`docker` command missing) | Live multi-container Docker Compose, cAdvisor, Prometheus scrape, and Grafana container runtime verification are `BLOCKED` on this host |
| `.env` file | Not present (only `.env.example`) | Local dev server requires copying `.env.example` to `.env` |

---

## 2. What Was Already Implemented Properly

1. **Project Structure & Tooling**: Clean monorepo separation across `backend/`, `frontend/`, `monitoring/`, `docs/`, and `.github/workflows/ci.yml`. TypeScript strict mode, ESLint, and Prettier are configured.
2. **Prisma Schema & Initial Migration**: All 12 normalized tables (`roles`, `users`, `services`, `health_checks`, `metric_snapshots`, `alert_rules`, `alerts`, `incidents`, `incident_notes`, `notifications`, `audit_logs`, `platform_settings`) have proper foreign keys, indexes, unique constraints, and a BOM-free SQL migration (`20261211000000_init`).
3. **Authentication & RBAC**: `bcryptjs` hashing, JWT issuance/verification, active-user DB lookup in `authenticate`, `requireRole` middleware, `ADMIN`-only guards on user management, service mutations, alert rule mutations, incident assignment, and settings updates. Password hashes are excluded from responses and redacted in Pino logs.
4. **Frontend Pages & Real Data Discipline**: All 10 UI views exist with loading/empty/error states, pagination, search/filtering, Recharts visualizations, and honest `"No data available"` messaging when cAdvisor/Prometheus/snapshots are unavailable.

---

## 3. Findings & Defects Identified During Inspection

### High Severity

1. **Docker Compose CORS Origin Conflict (`backend/src/config/env.ts`, `backend/src/app.ts`, `backend/src/sockets/socketServer.ts`, `.env.example`)**
   - `.env.example` sets `FRONTEND_URL=http://localhost:5173`. When a user copies `.env.example` to `.env` and runs `docker compose up --build`, Docker Compose substitutes `.env`'s `FRONTEND_URL` (`:5173`) instead of the fallback `http://localhost:3000`. Browser requests and Socket.IO handshakes from the Nginx container on `http://localhost:3000` would fail CORS checks.
2. **SSRF Module Node 24 Compatibility & IPv6 Literal Parsing (`backend/src/utils/ssrf.ts`)**
   - `URL.hostname` preserves square brackets for IPv6 literals (e.g., `[::1]`). Passing `[::1]` directly to `net.isIP()` returns `0`, causing IPv6 literals to bypass literal IP validation and fail DNS lookup instead of returning the explicit SSRF IP block error.
   - `performPinnedRequest` passes a custom `lookup` callback assuming `(err, address, family)`, but Node 20/24 `autoSelectFamily` invokes `lookup` with `{ all: true }`, expecting an array `[{ address, family }]`. Real HTTPS/HTTP checks on Node 24 can fail with socket lookup errors.
   - `http.request({ timeout })` only guards socket inactivity rather than total wall-clock duration against slow-drip responses.
3. **Invalid Incident Status Transitions Permitted (`backend/src/modules/incidents/incidents.service.ts`)**
   - `updateIncident` allows transitioning directly from `CLOSED` back to `OPEN` or `INVESTIGATING`, and from `RESOLVED`/`INVESTIGATING` back to `OPEN`, without enforcing an explicit state machine.

### Medium Severity

4. **Time-Series Query Truncation Returns Oldest Instead of Latest Rows (`backend/src/modules/monitoring/monitoring.service.ts`)**
   - `getInfrastructureMetrics` queries `orderBy: { collectedAt: 'asc' }, take: 500`. Once more than 500 snapshots exist (~4 hours), charts return the oldest 500 snapshots instead of the latest 500. The same issue affects `recentChecks` (`take: 1000` with `asc`) in `getMonitoringOverview`.
5. **N+1 Queries on Service Availability (`backend/src/modules/services/services.service.ts`, `backend/src/modules/monitoring/monitoring.service.ts`)**
   - `listServices` and `getMonitoringOverview` issue 2 `prisma.healthCheck.count` queries per service instead of a single `groupBy` query.
6. **Non-Atomic Platform Settings Update (`backend/src/modules/settings/settings.routes.ts`)**
   - `PUT /api/settings` executes sequential `prisma.platformSetting.upsert` calls outside a database transaction.
7. **Concurrent CPU Metric Sampling & Prometheus Route Cardinality (`backend/src/monitoring/metrics.ts`)**
   - Back-to-back calls to `collectLiveProcessMetrics()` (e.g., `OverviewPage` fetching `/overview` and `/metrics` simultaneously) reset `prevCpuUsage` over tiny millisecond windows.
   - Unmatched 404 paths record raw `req.path` as Prometheus `route` labels, risking unbounded metric cardinality.

### Low / Testing & Documentation Gaps

8. **Test Coverage Gaps**:
   - No automated tests for: expired/invalid JWTs, `runHealthCheckForService` HTTP 200/404/500/timeout/unreachable endpoints via a controlled local test server, SSRF redirect-to-private-IP blocking, `CPU_PERCENT`/`MEMORY_PERCENT`/`ERROR_RATE_PERCENT`/`SERVICE_DOWN` alert rule evaluation & cooldown behavior, invalid incident status transitions, and Socket.IO JWT auth / unauthorized rejection / event broadcasting.
   - Frontend tests only covered 5 basic cases without testing `AlertsPage`, `IncidentsPage`, `IncidentDetailPage`, `UsersPage`, or form validation errors.
9. **Documentation & Compose Polish**:
   - `README.md` lacks dedicated Troubleshooting and Known Limitations sections.
   - `docker-compose.yml` cAdvisor service benefits from `--docker_only=true` and `/run/docker.sock` / `/dev/disk` read-only mounts where supported.
