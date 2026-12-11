# CloudPulse Database Design

CloudPulse uses **MySQL 8.0** managed via **Prisma ORM** (`backend/prisma/schema.prisma`) with SQL migrations in `backend/prisma/migrations/`.

## Entity-Relationship Overview

```mermaid
erDiagram
    Role ||--o{ User : "has"
    User ||--o{ Service : "registers"
    User ||--o{ AlertRule : "creates"
    User ||--o{ Incident : "creates"
    User ||--o{ Incident : "assigned to"
    User ||--o{ IncidentNote : "authors"
    User ||--o{ Notification : "receives"
    User ||--o{ AuditLog : "performs"
    Service ||--o{ HealthCheck : "records"
    Service ||--o{ MetricSnapshot : "tracks"
    Service ||--o{ AlertRule : "scoped to"
    Service ||--o{ Alert : "triggers"
    Service ||--o{ Incident : "linked to"
    AlertRule ||--o{ Alert : "evaluates"
    Alert ||--o{ Incident : "escalates to"
    Incident ||--o{ IncidentNote : "contains"
```

## Core Tables

| Table | Purpose | Key Indexes / Constraints |
| --- | --- | --- |
| `roles` | Normalized RBAC roles (`ADMIN`, `OPERATOR`) | `UNIQUE(name)` |
| `users` | Authenticated platform accounts | `UNIQUE(email)`, `INDEX(roleId)`, `INDEX(isActive)` |
| `services` | Registered HTTP/HTTPS targets & probe config | `UNIQUE(name)`, `INDEX(currentStatus)`, `INDEX(isEnabled)`, `INDEX(category)` |
| `health_checks` | Individual probe results (status, HTTP code, latency, error) | `INDEX(serviceId, checkedAt DESC)`, `INDEX(checkedAt)` |
| `metric_snapshots` | Periodic 30s aggregated process/container snapshots | `INDEX(source, collectedAt DESC)`, `INDEX(collectedAt)` |
| `alert_rules` | Threshold & comparison definitions | `INDEX(isEnabled, metricType)`, `INDEX(serviceId)` |
| `alerts` | Triggered alerts with fingerprint-based suppression | `INDEX(status, severity)`, `INDEX(fingerprint, status)`, `INDEX(triggeredAt DESC)` |
| `incidents` | Incident lifecycle records & resolution summaries | `INDEX(status, severity)`, `INDEX(assignedToId)`, `INDEX(createdAt DESC)` |
| `incident_notes` | Chronological incident investigation timeline notes | `INDEX(incidentId, createdAt)` |
| `notifications` | User-scoped read/unread notifications | `INDEX(userId, isRead, createdAt DESC)` |
| `audit_logs` | Immutable action trail (actor, entity, details JSON, IP) | `INDEX(action, createdAt DESC)`, `INDEX(entityType, entityId)`, `INDEX(createdAt DESC)` |
| `platform_settings` | Admin-configurable retention & default probe intervals | `PRIMARY KEY(key)` |

## Data Retention Strategy

High-frequency raw HTTP telemetry is aggregated in memory by `prom-client` and persisted only as periodic 30-second `metric_snapshots`. An hourly background cleanup job deletes `health_checks` older than `HEALTH_CHECK_RETENTION_DAYS` (default `14`) and `metric_snapshots` older than `METRICS_RETENTION_DAYS` (default `7`).
