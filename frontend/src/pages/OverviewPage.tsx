import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  Activity,
  AlertOctagon,
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Cpu,
  Flame,
  Gauge,
  HardDrive,
  Server,
  ShieldAlert,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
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
import { EmptyState, ErrorState, LoadingState } from '../components/ui/States';
import { apiRequest } from '../services/apiClient';
import { InfrastructureMetricsResponse, MonitoringOverviewResponse } from '../types/api';
import { formatRelativeTime } from '../utils/formatters';

function NoChartData({ label }: { label: string }) {
  return (
    <div className="flex h-52 items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50/70 px-4 text-center text-xs text-slate-500">
      {label}
    </div>
  );
}

export function OverviewPage() {
  const overviewQuery = useQuery({
    queryKey: ['monitoring-overview'],
    queryFn: () =>
      apiRequest<{ success: boolean; data: MonitoringOverviewResponse }>('/monitoring/overview'),
  });

  const metricsQuery = useQuery({
    queryKey: ['monitoring-metrics', '1h'],
    queryFn: () =>
      apiRequest<{ success: boolean; data: InfrastructureMetricsResponse }>('/monitoring/metrics', {
        query: { range: '1h' },
      }),
  });

  if (overviewQuery.isLoading) {
    return <LoadingState label="Loading monitoring overview..." />;
  }

  if (overviewQuery.isError || !overviewQuery.data) {
    return (
      <ErrorState
        message={
          overviewQuery.error instanceof Error
            ? overviewQuery.error.message
            : 'Unable to fetch monitoring overview.'
        }
        onRetry={() => void overviewQuery.refetch()}
      />
    );
  }

  const overview = overviewQuery.data.data;
  const { summary, infrastructure, services, availabilityHistory, recentAlerts, recentIncidents, recentActivity } =
    overview;

  const series = (metricsQuery.data?.data.series ?? []).map((point) => ({
    time: new Date(point.collectedAt).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    }),
    cpuPercent: point.cpuPercent,
    memoryPercent: point.memoryPercent,
    avgResponseTimeMs: point.avgResponseTimeMs,
    requestRatePerMin: point.requestRatePerMin,
    errorRatePercent: point.errorRatePercent,
  }));

  const availabilityChartData = availabilityHistory.map((item) => ({
    time: new Date(item.timestamp).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    }),
    availabilityPercent: item.availabilityPercent,
    avgResponseTimeMs: item.avgResponseTimeMs,
  }));

  const summaryCards = [
    {
      label: 'Total Services',
      value: summary.totalServices,
      icon: Server,
      tone: 'text-navy-900 bg-slate-100',
    },
    {
      label: 'Healthy',
      value: summary.healthyServices,
      icon: CheckCircle2,
      tone: 'text-emerald-700 bg-emerald-50',
    },
    {
      label: 'Degraded',
      value: summary.degradedServices,
      icon: AlertTriangle,
      tone: 'text-amber-700 bg-amber-50',
    },
    {
      label: 'Down',
      value: summary.downServices,
      icon: AlertOctagon,
      tone: 'text-rose-700 bg-rose-50',
    },
    {
      label: 'Active Alerts',
      value: summary.activeAlerts,
      icon: ShieldAlert,
      tone: 'text-rose-700 bg-rose-50',
    },
    {
      label: 'Open Incidents',
      value: summary.openIncidents,
      icon: Flame,
      tone: 'text-amber-700 bg-amber-50',
    },
  ];

  return (
    <div className="space-y-6">
      {/* Top Summary Cards */}
      <section className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
        {summaryCards.map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500">{card.label}</span>
                <span className={`rounded-lg p-1.5 ${card.tone}`}>
                  <Icon className="h-4 w-4" />
                </span>
              </div>
              <p className="mt-2.5 text-2xl font-bold text-slate-900">{card.value}</p>
            </div>
          );
        })}
      </section>

      {/* Infrastructure Telemetry Strip */}
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Live Infrastructure Telemetry</h2>
            <p className="text-xs text-slate-500">
              Real-time metrics collected from the backend process, HTTP middleware, and cAdvisor
            </p>
          </div>
          <Link
            to="/infrastructure"
            className="inline-flex items-center gap-1 text-xs font-medium text-navy-800 hover:underline"
          >
            Full infrastructure view
            <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-6">
          <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3.5">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Backend CPU</span>
              <Cpu className="h-3.5 w-3.5 text-slate-400" />
            </div>
            <p className="mt-1.5 text-lg font-semibold text-slate-900">
              {infrastructure.process.cpuPercent}%
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">Node.js process</p>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3.5">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Backend Memory</span>
              <HardDrive className="h-3.5 w-3.5 text-slate-400" />
            </div>
            <p className="mt-1.5 text-lg font-semibold text-slate-900">
              {infrastructure.process.memoryUsedMb} MB
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">
              {infrastructure.process.memoryPercent}% of host RAM
            </p>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3.5">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Container CPU</span>
              <Server className="h-3.5 w-3.5 text-slate-400" />
            </div>
            <p className="mt-1.5 text-lg font-semibold text-slate-900">
              {infrastructure.containers.available &&
              infrastructure.containers.aggregateCpuPercent !== null
                ? `${infrastructure.containers.aggregateCpuPercent}%`
                : 'No data available'}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">
              {infrastructure.containers.available ? 'cAdvisor live' : 'cAdvisor offline'}
            </p>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3.5">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>API Avg Latency</span>
              <Gauge className="h-3.5 w-3.5 text-slate-400" />
            </div>
            <p className="mt-1.5 text-lg font-semibold text-slate-900">
              {infrastructure.process.avgResponseTimeMs} ms
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">1-min sliding window</p>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3.5">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Request Rate</span>
              <Activity className="h-3.5 w-3.5 text-slate-400" />
            </div>
            <p className="mt-1.5 text-lg font-semibold text-slate-900">
              {infrastructure.process.requestRatePerMin} /min
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">
              {infrastructure.process.activeRequests} active
            </p>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3.5">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>HTTP Error Rate</span>
              <AlertTriangle className="h-3.5 w-3.5 text-slate-400" />
            </div>
            <p className="mt-1.5 text-lg font-semibold text-slate-900">
              {infrastructure.process.errorRatePercent}%
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">5xx responses</p>
          </div>
        </div>
      </section>

      {/* Charts Grid */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="text-sm font-semibold text-slate-900">CPU &amp; Memory Utilization (%)</h3>
          <p className="mb-4 text-xs text-slate-500">Backend process historical snapshots (1h)</p>
          {series.length === 0 ? (
            <NoChartData label="No data available yet — metric snapshots are recorded every 30 seconds." />
          ) : (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={series}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="time" tick={{ fontSize: 11 }} stroke="#64748b" />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} stroke="#64748b" />
                  <Tooltip />
                  <Area
                    type="monotone"
                    dataKey="cpuPercent"
                    name="CPU %"
                    stroke="#0f172a"
                    fill="#cbd5e1"
                    fillOpacity={0.35}
                  />
                  <Area
                    type="monotone"
                    dataKey="memoryPercent"
                    name="Memory %"
                    stroke="#0284c7"
                    fill="#bae6fd"
                    fillOpacity={0.3}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="text-sm font-semibold text-slate-900">
            API Response Time &amp; Request Volume
          </h3>
          <p className="mb-4 text-xs text-slate-500">Observed HTTP latency (ms) and requests/min</p>
          {series.length === 0 ? (
            <NoChartData label="No data available yet — waiting for API traffic snapshots." />
          ) : (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={series}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="time" tick={{ fontSize: 11 }} stroke="#64748b" />
                  <YAxis tick={{ fontSize: 11 }} stroke="#64748b" />
                  <Tooltip />
                  <Line
                    type="monotone"
                    dataKey="avgResponseTimeMs"
                    name="Avg Latency (ms)"
                    stroke="#0f172a"
                    strokeWidth={2}
                    dot={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="requestRatePerMin"
                    name="Requests/min"
                    stroke="#059669"
                    strokeWidth={2}
                    dot={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="text-sm font-semibold text-slate-900">API Error Rate (%)</h3>
          <p className="mb-4 text-xs text-slate-500">HTTP 5xx percentage over recent intervals</p>
          {series.length === 0 ? (
            <NoChartData label="No data available yet." />
          ) : (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={series}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="time" tick={{ fontSize: 11 }} stroke="#64748b" />
                  <YAxis domain={[0, 'auto']} tick={{ fontSize: 11 }} stroke="#64748b" />
                  <Tooltip />
                  <Area
                    type="monotone"
                    dataKey="errorRatePercent"
                    name="Error Rate %"
                    stroke="#e11d48"
                    fill="#fecdd3"
                    fillOpacity={0.45}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="text-sm font-semibold text-slate-900">Service Availability History (24h)</h3>
          <p className="mb-4 text-xs text-slate-500">Hourly health-check pass percentage across services</p>
          {availabilityChartData.length === 0 ? (
            <NoChartData label="No data available — register and run health checks on a service to populate availability history." />
          ) : (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={availabilityChartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="time" tick={{ fontSize: 11 }} stroke="#64748b" />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} stroke="#64748b" />
                  <Tooltip />
                  <Bar
                    dataKey="availabilityPercent"
                    name="Availability %"
                    fill="#059669"
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </section>

      {/* Service Health Overview Table */}
      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Service Health Overview</h2>
            <p className="text-xs text-slate-500">Live status of every registered service</p>
          </div>
          <Link
            to="/services"
            className="text-xs font-medium text-navy-800 hover:underline"
          >
            Manage services
          </Link>
        </div>
        {services.length === 0 ? (
          <div className="p-6">
            <EmptyState
              title="No services registered"
              description="Register an HTTP or HTTPS endpoint to begin automated availability monitoring."
              action={
                <Link
                  to="/services"
                  className="rounded-lg bg-navy-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-navy-800"
                >
                  Go to Services
                </Link>
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <tr>
                  <th className="px-5 py-3">Service</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Response Time</th>
                  <th className="px-4 py-3">24h Availability</th>
                  <th className="px-4 py-3">Last Checked</th>
                  <th className="px-4 py-3">Open Incidents</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {services.map((svc) => (
                  <tr key={svc.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3">
                      <Link
                        to={`/services/${svc.id}`}
                        className="font-medium text-navy-900 hover:underline"
                      >
                        {svc.name}
                      </Link>
                      <p className="truncate max-w-xs text-xs text-slate-400">{svc.endpoint}</p>
                    </td>
                    <td className="px-4 py-3 text-xs font-medium text-slate-600">{svc.category}</td>
                    <td className="px-4 py-3">
                      <ServiceStatusBadge status={svc.currentStatus} />
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700 font-mono">
                      {svc.lastResponseTimeMs !== null ? `${svc.lastResponseTimeMs} ms` : 'No data'}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700">
                      {svc.availability24hPercent !== null && svc.availability24hPercent !== undefined
                        ? `${svc.availability24hPercent}%`
                        : 'No data'}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500">
                      {formatRelativeTime(svc.lastCheckedAt)}
                    </td>
                    <td className="px-4 py-3 text-xs font-medium text-slate-700">
                      {svc.openIncidentsCount ?? 0}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Bottom 3-Column Feed: Alerts, Incidents, Activity */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">Recent Alerts</h3>
            <Link to="/alerts" className="text-xs font-medium text-navy-800 hover:underline">
              View all
            </Link>
          </div>
          {recentAlerts.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-500">No alerts recorded.</p>
          ) : (
            <ul className="space-y-3">
              {recentAlerts.map((alert) => (
                <li key={alert.id} className="rounded-lg border border-slate-100 bg-slate-50/70 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <SeverityBadge severity={alert.severity} />
                    <AlertStatusBadge status={alert.status} />
                  </div>
                  <p className="mt-1.5 text-xs font-semibold text-slate-900">{alert.title}</p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    {formatRelativeTime(alert.triggeredAt)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">Incident Overview</h3>
            <Link to="/incidents" className="text-xs font-medium text-navy-800 hover:underline">
              View all
            </Link>
          </div>
          {recentIncidents.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-500">No incidents created.</p>
          ) : (
            <ul className="space-y-3">
              {recentIncidents.map((inc) => (
                <li key={inc.id} className="rounded-lg border border-slate-100 bg-slate-50/70 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <SeverityBadge severity={inc.severity} />
                    <IncidentStatusBadge status={inc.status} />
                  </div>
                  <Link
                    to={`/incidents/${inc.id}`}
                    className="mt-1.5 block text-xs font-semibold text-navy-900 hover:underline"
                  >
                    {inc.title}
                  </Link>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    {inc.assignedTo ? `Assigned to ${inc.assignedTo.name}` : 'Unassigned'} •{' '}
                    {formatRelativeTime(inc.createdAt)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">Recent Activity</h3>
            <Link to="/audit-logs" className="text-xs font-medium text-navy-800 hover:underline">
              Audit logs
            </Link>
          </div>
          {recentActivity.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-500">No activity recorded yet.</p>
          ) : (
            <ul className="space-y-2.5">
              {recentActivity.slice(0, 7).map((entry) => (
                <li key={entry.id} className="border-b border-slate-100 pb-2 last:border-b-0">
                  <p className="text-xs font-medium text-slate-800">{entry.action}</p>
                  <p className="text-[11px] text-slate-500">
                    {entry.actorEmail ?? 'Monitoring Engine'} • {entry.entityType} •{' '}
                    {formatRelativeTime(entry.createdAt)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}
