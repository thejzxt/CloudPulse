# CloudPulse REST API Documentation

All API routes are prefixed with `/api` (except `/health` and `/metrics`). Protected routes require `Authorization: Bearer <jwt_token>`.

## Response Format

Success response:
```json
{
  "success": true,
  "message": "Optional status message",
  "data": {}
}
```

Paginated response:
```json
{
  "success": true,
  "data": [],
  "pagination": {
    "page": 1,
    "limit": 25,
    "total": 42,
    "totalPages": 2
  }
}
```

Error response:
```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Request validation failed",
    "details": []
  }
}
```

## Endpoints

### System
- `GET /health` — Backend liveness probe.
- `GET /metrics` — Prometheus exposition endpoint (`text/plain`).

### Authentication (`/api/auth`)
- `POST /api/auth/register` — Register an `OPERATOR` account (`name`, `email`, `password`).
- `POST /api/auth/login` — Authenticate and receive JWT (`email`, `password`).
- `POST /api/auth/logout` — Authenticated logout audit event.
- `GET /api/auth/me` — Return authenticated user profile & role.

### Services (`/api/services`)
- `GET /api/services` — List services (`page`, `limit`, `category`, `status`, `isEnabled`, `search`, `sortBy`, `sortOrder`).
- `POST /api/services` (`ADMIN`) — Register a new service with SSRF validation.
- `GET /api/services/:id` — Service details, 24h/7d availability, recent checks, alerts, and incidents.
- `PUT /api/services/:id` (`ADMIN`) — Update service configuration or toggle `isEnabled`.
- `DELETE /api/services/:id` (`ADMIN`) — Remove service and its health-check history.
- `POST /api/services/:id/check` — Trigger an immediate SSRF-validated health check.

### Monitoring (`/api/monitoring`)
- `GET /api/monitoring/overview` — Dashboard summary counts, live telemetry, services, availability history, recent alerts/incidents/activity.
- `GET /api/monitoring/metrics?range=1h|6h|24h|7d` — Live telemetry + historical `MetricSnapshot` series.
- `GET /api/monitoring/health` — Subsystem readiness (MySQL connectivity, scheduler status, Prometheus, cAdvisor).
- `GET /api/monitoring/services/:id/history` — Paginated health checks for a service.

### Alerts (`/api/alerts`)
- `GET /api/alerts` — List alerts (`status`, `severity`, `serviceId`, `search`, `page`, `limit`).
- `GET /api/alerts/rules` — List configured alert rules.
- `POST /api/alerts/rules` (`ADMIN`) — Create an alert threshold rule.
- `PUT /api/alerts/rules/:id` (`ADMIN`) — Update an alert rule.
- `DELETE /api/alerts/rules/:id` (`ADMIN`) — Delete an alert rule.
- `PATCH /api/alerts/:id/acknowledge` — Acknowledge an active alert.
- `PATCH /api/alerts/:id/resolve` — Resolve an alert.

### Incidents (`/api/incidents`)
- `GET /api/incidents` — List incidents (`status`, `severity`, `serviceId`, `assignedToId`, `search`, `page`, `limit`).
- `POST /api/incidents` — Create an incident manually or linked to an `alertId`. (`assignedToId` requires `ADMIN`).
- `GET /api/incidents/:id` — Incident details including chronological `notes`.
- `PATCH /api/incidents/:id` — Update `status`, `resolutionNotes`, or `assignedToId` (`assignedToId` requires `ADMIN`).
- `POST /api/incidents/:id/notes` — Append an investigation note.

### Notifications (`/api/notifications`)
- `GET /api/notifications` — List current user notifications (`isRead`, `type`, `page`, `limit`) + `unreadCount`.
- `PATCH /api/notifications/read-all` — Mark all unread notifications as read.
- `PATCH /api/notifications/:id/read` — Mark a notification as read.

### Users (`ADMIN` only — `/api/users`)
- `GET /api/users` — List users with pagination and filtering.
- `POST /api/users` — Create an `ADMIN` or `OPERATOR` user.
- `GET /api/users/:id` — Get user details.
- `PUT /api/users/:id` — Update user profile, role, active state, or password.
- `DELETE /api/users/:id` — Delete user (cannot delete self).

### Audit & Settings
- `GET /api/audit-logs` — Paginated, searchable audit log (`action`, `entityType`, `actorId`, `search`).
- `GET /api/settings` — Read platform monitoring settings.
- `PUT /api/settings` (`ADMIN`) — Update persisted retention & probe defaults.
