import { AlertStatus, IncidentStatus, ServiceStatus, Severity } from '../../types/api';

export function ServiceStatusBadge({ status }: { status: ServiceStatus }) {
  const styles: Record<ServiceStatus, string> = {
    HEALTHY: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    DEGRADED: 'bg-amber-50 text-amber-700 border-amber-200',
    DOWN: 'bg-rose-50 text-rose-700 border-rose-200',
    UNKNOWN: 'bg-slate-100 text-slate-600 border-slate-200',
  };
  const dotStyles: Record<ServiceStatus, string> = {
    HEALTHY: 'bg-emerald-500',
    DEGRADED: 'bg-amber-500',
    DOWN: 'bg-rose-500',
    UNKNOWN: 'bg-slate-400',
  };

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${styles[status]}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${dotStyles[status]}`} />
      {status}
    </span>
  );
}

export function SeverityBadge({ severity }: { severity: Severity }) {
  const styles: Record<Severity, string> = {
    CRITICAL: 'bg-rose-50 text-rose-700 border-rose-200',
    WARNING: 'bg-amber-50 text-amber-700 border-amber-200',
    INFO: 'bg-sky-50 text-sky-700 border-sky-200',
  };

  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium ${styles[severity]}`}
    >
      {severity}
    </span>
  );
}

export function AlertStatusBadge({ status }: { status: AlertStatus }) {
  const styles: Record<AlertStatus, string> = {
    ACTIVE: 'bg-rose-50 text-rose-700 border-rose-200',
    ACKNOWLEDGED: 'bg-amber-50 text-amber-700 border-amber-200',
    RESOLVED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  };

  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium ${styles[status]}`}
    >
      {status}
    </span>
  );
}

export function IncidentStatusBadge({ status }: { status: IncidentStatus }) {
  const styles: Record<IncidentStatus, string> = {
    OPEN: 'bg-rose-50 text-rose-700 border-rose-200',
    INVESTIGATING: 'bg-amber-50 text-amber-700 border-amber-200',
    RESOLVED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    CLOSED: 'bg-slate-100 text-slate-600 border-slate-200',
  };

  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium ${styles[status]}`}
    >
      {status}
    </span>
  );
}
