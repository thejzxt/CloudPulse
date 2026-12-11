# CloudPulse Architecture

## Overview

CloudPulse separates presentation, API & monitoring orchestration, relational persistence, and time-series container/runtime observability into distinct components:

```mermaid
flowchart LR
    User["Browser (React + Vite + Tailwind)"] -->|REST / HTTPS| Nginx["Nginx Reverse Proxy / Static Assets"]
    User <-->|WebSocket (Socket.IO + JWT)| Nginx
    Nginx -->|/api & /socket.io| Backend["Backend API & Scheduler (Node.js + Express + TS)"]
    Backend -->|Prisma ORM| MySQL[("MySQL 8.0")]
    Backend -->|SSRF-Validated HTTP/S Probes| Targets["Registered External Services"]
    Prometheus["Prometheus"] -->|Scrape /metrics| Backend
    Prometheus -->|Scrape :8080/metrics| cAdvisor["cAdvisor (Docker Metrics)"]
    Backend -->|Query Instant Metrics| Prometheus
    Backend -->|Query Container Stats| cAdvisor
    Grafana["Grafana"] -->|PromQL| Prometheus
```

## Component Responsibilities

### 1. Frontend (`frontend/`)
- Built with React 18, TypeScript, Vite, Tailwind CSS, React Router, TanStack Query, Recharts, and Socket.IO Client.
- Stores JWT in `localStorage` and attaches `Authorization: Bearer <token>` on every API request and Socket.IO handshake.
- Enforces route protection (`ProtectedRoute`) and admin-only route guards (`AdminRoute`).
- Separates real backend process telemetry, Prometheus scrape state, cAdvisor container telemetry, and external service probe results. Displays `"No data available"` whenever a collector is offline.

### 2. Backend API & Monitoring Engine (`backend/`)
- Express.js + TypeScript modular architecture (`auth`, `users`, `services`, `monitoring`, `alerts`, `incidents`, `notifications`, `audit`, `settings`).
- **Security**: Helmet headers, strict CORS origin, Express rate limiting (with stricter limiter on `/api/auth`), Zod request validation, bcrypt password hashing, JWT authentication, and RBAC (`ADMIN` vs `OPERATOR`).
- **SSRF Defense (`src/utils/ssrf.ts`)**: Enforces `http:`/`https:` schemes, blocks private/loopback/link-local/metadata IP ranges (IPv4 & IPv6), validates DNS resolution before connection, pins resolved IPs during socket lookup to prevent DNS rebinding, manually revalidates redirects, and enforces timeouts and byte caps.
- **Monitoring Scheduler (`src/jobs/monitoringEngine.ts`)**:
  - Evaluates due enabled services every 5s according to each service's `intervalSec`.
  - Records `MetricSnapshot` rows every 30s.
  - Prunes historical `HealthCheck` and `MetricSnapshot` tables hourly based on configurable retention days.
- **Real-time (`src/sockets/socketServer.ts`)**: Authenticates Socket.IO handshakes with JWT, verifies active account status, joins user/role rooms, and emits `service:status_changed`, `monitoring:health_check`, `monitoring:metrics`, `alert:created`, `alert:updated`, `incident:created`, `incident:updated`, and `notification:new`.

### 3. Monitoring Infrastructure (`monitoring/`)
- `prom-client` instruments the Node.js process (`cloudpulse_process_*`), HTTP counters/histograms (`cloudpulse_http_*`), service availability gauges (`cloudpulse_service_health_status`), and active alert gauges (`cloudpulse_active_alerts`) at `GET /metrics`.
- Prometheus scrapes `backend:4000/metrics` and `cadvisor:8080`.
- Grafana provisions the Prometheus datasource and `CloudPulse Infrastructure & Service Observability` dashboard automatically.
