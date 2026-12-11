import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, RefreshCw } from 'lucide-react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertStatusBadge,
  IncidentStatusBadge,
  ServiceStatusBadge,
  SeverityBadge,
} from '../components/ui/Badges';
import { ErrorState, LoadingState } from '../components/ui/States';
import { useToast } from '../context/ToastContext';
import { ApiError, apiRequest } from '../services/apiClient';
import { Alert, HealthCheckRecord, Incident, Service } from '../types/api';
import { formatDateTime, formatRelativeTime } from '../utils/formatters';

interface ServiceDetailResponse {
  success: boolean;
  data: Service & {
    healthChecks: HealthCheckRecord[];
    alerts: Alert[];
    incidents: Incident[];
  };
}

export function ServiceDetailPage() {
  const { id } = useParams<{ id: string }>();
  const queryClient = useQueryClient();
  const { addToast } = useToast();

  const detailQuery = useQuery({
    queryKey: ['service-detail', id],
    queryFn: () => apiRequest<ServiceDetailResponse>(`/services/${id}`),
    enabled: Boolean(id),
  });

  const checkNowMutation = useMutation({
    mutationFn: () => apiRequest(`/services/${id}/check`, { method: 'POST' }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['service-detail', id] });
      void queryClient.invalidateQueries({ queryKey: ['services'] });
      addToast({ title: 'Health check executed', variant: 'success' });
    },
    onError: (err) => {
      addToast({
        title: 'Health check failed',
        description: err instanceof ApiError ? err.message : undefined,
        variant: 'error',
      });
    },
  });

  if (detailQuery.isLoading) {
    return <LoadingState label="Loading service telemetry..." />;
  }

  if (detailQuery.isError || !detailQuery.data) {
    return (
      <ErrorState
        message={
          detailQuery.error instanceof Error
            ? detailQuery.error.message
            : 'Failed to load service details.'
        }
        onRetry={() => void detailQuery.refetch()}
      />
    );
  }

  const service = detailQuery.data.data;
  const chartData = [...service.healthChecks]
    .reverse()
    .map((hc) => ({
      time: new Date(hc.checkedAt).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }),
      responseTimeMs: hc.responseTimeMs,
    }));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to="/services"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Services
        </Link>

        <button
          type="button"
          onClick={() => checkNowMutation.mutate()}
          disabled={checkNowMutation.isPending}
          className="inline-flex items-center gap-1.5 rounded-lg bg-navy-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-navy-800 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${checkNowMutation.isPending ? 'animate-spin' : ''}`} />
          Run Check Now
        </button>
      </div>

      {/* Header Summary */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-3">
              <h2 className="text-lg font-bold text-slate-900">{service.name}</h2>
              <ServiceStatusBadge status={service.currentStatus} />
              <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                {service.category}
              </span>
            </div>
            <p className="mt-1 font-mono text-xs text-slate-500">{service.endpoint}</p>
            {service.description && (
              <p className="mt-2 text-sm text-slate-600">{service.description}</p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 text-xs">
            <div className="rounded-lg bg-slate-50 px-3 py-2">
              <span className="text-slate-500">24h Uptime</span>
              <p className="mt-0.5 text-base font-semibold text-slate-900">
                {service.availability24hPercent !== null && service.availability24hPercent !== undefined
                  ? `${service.availability24hPercent}%`
                  : 'No data'}
              </p>
            </div>
            <div className="rounded-lg bg-slate-50 px-3 py-2">
              <span className="text-slate-500">7d Uptime</span>
              <p className="mt-0.5 text-base font-semibold text-slate-900">
                {service.availability7dPercent !== null && service.availability7dPercent !== undefined
                  ? `${service.availability7dPercent}%`
                  : 'No data'}
              </p>
            </div>
            <div className="rounded-lg bg-slate-50 px-3 py-2">
              <span className="text-slate-500">Last Latency</span>
              <p className="mt-0.5 text-base font-semibold text-slate-900 font-mono">
                {service.lastResponseTimeMs !== null ? `${service.lastResponseTimeMs} ms` : 'No data'}
              </p>
            </div>
            <div className="rounded-lg bg-slate-50 px-3 py-2">
              <span className="text-slate-500">Interval / Exp HTTP</span>
              <p className="mt-0.5 text-base font-semibold text-slate-900">
                {service.intervalSec}s / {service.expectedStatus}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Response Time Trend */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <h3 className="text-sm font-semibold text-slate-900">Response Time History (ms)</h3>
        <p className="mb-4 text-xs text-slate-500">Recent 30 executed health checks</p>
        {chartData.length === 0 ? (
          <div className="flex h-52 items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50 text-xs text-slate-500">
            No health checks recorded yet.
          </div>
        ) : (
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="time" tick={{ fontSize: 11 }} stroke="#64748b" />
                <YAxis tick={{ fontSize: 11 }} stroke="#64748b" />
                <Tooltip />
                <Line
                  type="monotone"
                  dataKey="responseTimeMs"
                  name="Response Time (ms)"
                  stroke="#0f172a"
                  strokeWidth={2}
                  dot={{ r: 2 }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* Health Checks Table */}
      <div className="rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-4">
          <h3 className="text-sm font-semibold text-slate-900">Health Check Execution Log</h3>
        </div>
        {service.healthChecks.length === 0 ? (
          <p className="p-6 text-center text-xs text-slate-500">No health checks recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 font-medium text-slate-500">
                <tr>
                  <th className="px-5 py-3">Checked At</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">HTTP Code</th>
                  <th className="px-4 py-3">Response Time</th>
                  <th className="px-4 py-3">Message</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {service.healthChecks.map((hc) => (
                  <tr key={hc.id}>
                    <td className="px-5 py-3 text-slate-700">{formatDateTime(hc.checkedAt)}</td>
                    <td className="px-4 py-3">
                      <ServiceStatusBadge status={hc.status} />
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-700">
                      {hc.httpStatus ?? 'N/A'}
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-700">
                      {hc.responseTimeMs !== null ? `${hc.responseTimeMs} ms` : 'N/A'}
                    </td>
                    <td className="px-4 py-3 text-slate-500">{hc.errorMessage ?? 'OK'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Related Alerts & Incidents */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="mb-3 text-sm font-semibold text-slate-900">Recent Service Alerts</h3>
          {service.alerts.length === 0 ? (
            <p className="py-4 text-xs text-slate-500">No alerts triggered for this service.</p>
          ) : (
            <ul className="space-y-2.5">
              {service.alerts.map((a) => (
                <li key={a.id} className="rounded-lg border border-slate-100 bg-slate-50 p-3 text-xs">
                  <div className="flex items-center justify-between">
                    <SeverityBadge severity={a.severity} />
                    <AlertStatusBadge status={a.status} />
                  </div>
                  <p className="mt-1.5 font-semibold text-slate-900">{a.title}</p>
                  <p className="mt-0.5 text-slate-500">{formatRelativeTime(a.triggeredAt)}</p>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="mb-3 text-sm font-semibold text-slate-900">Related Incidents</h3>
          {service.incidents.length === 0 ? (
            <p className="py-4 text-xs text-slate-500">No incidents linked to this service.</p>
          ) : (
            <ul className="space-y-2.5">
              {service.incidents.map((inc) => (
                <li key={inc.id} className="rounded-lg border border-slate-100 bg-slate-50 p-3 text-xs">
                  <div className="flex items-center justify-between">
                    <SeverityBadge severity={inc.severity} />
                    <IncidentStatusBadge status={inc.status} />
                  </div>
                  <Link
                    to={`/incidents/${inc.id}`}
                    className="mt-1.5 block font-semibold text-navy-900 hover:underline"
                  >
                    {inc.title}
                  </Link>
                  <p className="mt-0.5 text-slate-500">{formatRelativeTime(inc.createdAt)}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
