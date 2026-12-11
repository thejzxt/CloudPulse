export type RoleName = 'ADMIN' | 'OPERATOR';
export type ServiceCategory = 'API' | 'WEB' | 'DATABASE' | 'CACHE' | 'WORKER' | 'OTHER';
export type ServiceStatus = 'HEALTHY' | 'DEGRADED' | 'DOWN' | 'UNKNOWN';
export type Severity = 'CRITICAL' | 'WARNING' | 'INFO';
export type AlertStatus = 'ACTIVE' | 'ACKNOWLEDGED' | 'RESOLVED';
export type AlertMetricType =
  | 'SERVICE_DOWN'
  | 'RESPONSE_TIME_MS'
  | 'CPU_PERCENT'
  | 'MEMORY_PERCENT'
  | 'ERROR_RATE_PERCENT';
export type ComparisonOperator = 'GT' | 'GTE' | 'LT' | 'LTE' | 'EQ';
export type IncidentStatus = 'OPEN' | 'INVESTIGATING' | 'RESOLVED' | 'CLOSED';
export type NotificationType =
  | 'ALERT_TRIGGERED'
  | 'SERVICE_OUTAGE'
  | 'SERVICE_RECOVERED'
  | 'INCIDENT_ASSIGNED'
  | 'INCIDENT_RESOLVED'
  | 'SYSTEM';

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface User {
  id: string;
  name: string;
  email: string;
  role: RoleName;
  roleDescription?: string;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt?: string;
}

export interface Service {
  id: string;
  name: string;
  description: string | null;
  category: ServiceCategory;
  endpoint: string;
  intervalSec: number;
  timeoutMs: number;
  expectedStatus: number;
  isEnabled: boolean;
  currentStatus: ServiceStatus;
  lastCheckedAt: string | null;
  lastResponseTimeMs: number | null;
  consecutiveFailures: number;
  createdAt: string;
  updatedAt: string;
  availability24hPercent?: number | null;
  availability7dPercent?: number | null;
  openIncidentsCount?: number;
}

export interface HealthCheckRecord {
  id: string;
  serviceId: string;
  status: ServiceStatus;
  httpStatus: number | null;
  responseTimeMs: number | null;
  errorMessage: string | null;
  checkedAt: string;
}

export interface AlertRule {
  id: string;
  name: string;
  description: string | null;
  metricType: AlertMetricType;
  operator: ComparisonOperator;
  threshold: number;
  severity: Severity;
  cooldownSec: number;
  isEnabled: boolean;
  serviceId: string | null;
  service?: { id: string; name: string; category: ServiceCategory } | null;
  createdAt: string;
  updatedAt: string;
}

export interface Alert {
  id: string;
  ruleId: string | null;
  serviceId: string | null;
  title: string;
  description: string;
  severity: Severity;
  status: AlertStatus;
  conditionSummary: string;
  triggeredValue: number | null;
  triggeredAt: string;
  acknowledgedAt: string | null;
  resolvedAt: string | null;
  service?: { id: string; name: string; category?: ServiceCategory } | null;
  rule?: { id: string; name: string; metricType: AlertMetricType } | null;
}

export interface IncidentNote {
  id: string;
  incidentId: string;
  content: string;
  createdAt: string;
  author: { id: string; name: string; email: string };
}

export interface Incident {
  id: string;
  title: string;
  description: string;
  severity: Severity;
  status: IncidentStatus;
  serviceId: string | null;
  alertId: string | null;
  assignedToId: string | null;
  createdById: string;
  resolutionNotes: string | null;
  resolvedAt: string | null;
  closedAt: string | null;
  createdAt: string;
  updatedAt: string;
  service?: { id: string; name: string; category?: ServiceCategory; currentStatus?: ServiceStatus } | null;
  alert?: { id: string; title: string; severity: Severity; status: AlertStatus } | null;
  assignedTo?: { id: string; name: string; email: string } | null;
  createdBy?: { id: string; name: string; email: string } | null;
  notes?: IncidentNote[];
}

export interface NotificationItem {
  id: string;
  userId: string;
  type: NotificationType;
  title: string;
  message: string;
  severity: Severity;
  isRead: boolean;
  readAt: string | null;
  relatedEntityType: string | null;
  relatedEntityId: string | null;
  createdAt: string;
}

export interface AuditLogItem {
  id: string;
  actorId: string | null;
  actorEmail: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  details: Record<string, unknown> | null;
  ipAddress: string | null;
  createdAt: string;
  actor?: { id: string; name: string; email: string } | null;
}

export interface LiveProcessMetrics {
  cpuPercent: number;
  memoryPercent: number;
  memoryUsedMb: number;
  memoryTotalMb: number;
  heapUsedMb: number;
  avgResponseTimeMs: number;
  requestRatePerMin: number;
  errorRatePercent: number;
  activeRequests: number;
}

export interface ContainerMetricItem {
  name: string;
  cpuPercent: number | null;
  memoryUsageMb: number | null;
  memoryLimitMb: number | null;
  memoryPercent: number | null;
  networkRxBytes: number | null;
  networkTxBytes: number | null;
}

export interface ContainerMetricsSummary {
  available: boolean;
  source: 'CADVISOR' | 'PROMETHEUS' | 'NONE';
  reason?: string;
  containers: ContainerMetricItem[];
  aggregateCpuPercent: number | null;
  aggregateMemoryPercent: number | null;
  aggregateNetworkRxBytes: number | null;
  aggregateNetworkTxBytes: number | null;
}

export interface PrometheusStatusSummary {
  available: boolean;
  url: string | null;
  targetsUp: number | null;
  scrapeRatePerSec: number | null;
  reason?: string;
}

export interface MetricSnapshot {
  id: string;
  source: string;
  cpuPercent: number | null;
  memoryPercent: number | null;
  memoryUsedMb: number | null;
  memoryTotalMb: number | null;
  avgResponseTimeMs: number | null;
  requestRatePerMin: number | null;
  errorRatePercent: number | null;
  activeRequests: number | null;
  containerCpuPercent: number | null;
  containerMemoryPercent: number | null;
  collectedAt: string;
}

export interface MonitoringOverviewResponse {
  summary: {
    totalServices: number;
    healthyServices: number;
    degradedServices: number;
    downServices: number;
    unknownServices: number;
    activeAlerts: number;
    openIncidents: number;
  };
  infrastructure: {
    process: LiveProcessMetrics;
    prometheus: PrometheusStatusSummary;
    containers: ContainerMetricsSummary;
  };
  services: Service[];
  availabilityHistory: Array<{
    timestamp: string;
    availabilityPercent: number;
    avgResponseTimeMs: number | null;
    checksCount: number;
  }>;
  recentAlerts: Alert[];
  recentIncidents: Incident[];
  recentActivity: AuditLogItem[];
}

export interface InfrastructureMetricsResponse {
  range: '1h' | '6h' | '24h' | '7d';
  live: {
    process: LiveProcessMetrics;
    prometheus: PrometheusStatusSummary;
    containers: ContainerMetricsSummary;
  };
  series: MetricSnapshot[];
}

export interface PlatformSettings {
  healthCheckDefaultIntervalSec: number;
  healthCheckDefaultTimeoutMs: number;
  metricsRetentionDays: number;
  healthCheckRetentionDays: number;
  alertDefaultCooldownSec: number;
  ssrfProtectionEnabled: boolean;
  prometheusConfigured: boolean;
  cadvisorConfigured: boolean;
}
