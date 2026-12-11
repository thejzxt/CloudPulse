import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Activity, Container, Cpu, ExternalLink, HardDrive, Radio } from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ErrorState, LoadingState } from '../components/ui/States';
import { apiRequest } from '../services/apiClient';
import { InfrastructureMetricsResponse } from '../types/api';
import { formatBytes } from '../utils/formatters';

type TimeRange = '1h' | '6h' | '24h' | '7d';

export function InfrastructurePage() {
  const [range, setRange] = useState<TimeRange>('1h');

  const metricsQuery = useQuery({
    queryKey: ['monitoring-metrics', range],
    queryFn: () =>
      apiRequest<{ success: boolean; data: InfrastructureMetricsResponse }>('/monitoring/metrics', {
        query: { range },
      }),
  });

  if (metricsQuery.isLoading) {
    return <LoadingState label="Loading infrastructure metrics..." />;
  }

  if (metricsQuery.isError || !metricsQuery.data) {
    return (
      <ErrorState
        message={
          metricsQuery.error instanceof Error
            ? metricsQuery.error.message
            : 'Failed to load infrastructure metrics.'
        }
        onRetry={() => void metricsQuery.refetch()}
      />
    );
  }

  const { live, series } = metricsQuery.data.data;
  const chartData = series.map((s) => ({
    time: new Date(s.collectedAt).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    }),
    cpuPercent: s.cpuPercent,
    memoryPercent: s.memoryPercent,
    containerCpuPercent: s.containerCpuPercent,
    containerMemoryPercent: s.containerMemoryPercent,
    avgResponseTimeMs: s.avgResponseTimeMs,
    requestRatePerMin: s.requestRatePerMin,
    errorRatePercent: s.errorRatePercent,
  }));

  const promExternalUrl = import.meta.env.VITE_PROMETHEUS_URL;
  const grafanaExternalUrl = import.meta.env.VITE_GRAFANA_URL;

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white px-5 py-4">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">
            Infrastructure &amp; Container Observability
          </h2>
          <p className="text-xs text-slate-500">
            Backend process metrics, Prometheus scrape health, and cAdvisor container telemetry are separated clearly by source.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
            {(['1h', '6h', '24h', '7d'] as TimeRange[]).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRange(r)}
                className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                  range === r
                    ? 'bg-navy-900 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {r}
              </button>
            ))}
          </div>

          {promExternalUrl && (
            <a
              href={promExternalUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Prometheus
              <ExternalLink className="h-3 w-3" />
            </a>
          )}
          {grafanaExternalUrl && (
            <a
              href={grafanaExternalUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Grafana
              <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
      </div>

      {/* Source Comparison Cards */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* 1. Backend Process */}
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
              <Cpu className="h-4 w-4 text-navy-900" />
              Backend Process (Node.js)
            </span>
            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
              Live
            </span>
          </div>
          <dl className="mt-4 grid grid-cols-2 gap-3 text-xs">
            <div>
              <dt className="text-slate-500">CPU Utilization</dt>
              <dd className="mt-0.5 text-base font-semibold text-slate-900">
                {live.process.cpuPercent}%
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">RSS Memory</dt>
              <dd className="mt-0.5 text-base font-semibold text-slate-900">
                {live.process.memoryUsedMb} MB ({live.process.memoryPercent}%)
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">V8 Heap Used</dt>
              <dd className="mt-0.5 text-sm font-medium text-slate-800">
                {live.process.heapUsedMb} MB
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Active / Rate</dt>
              <dd className="mt-0.5 text-sm font-medium text-slate-800">
                {live.process.activeRequests} / {live.process.requestRatePerMin} rpm
              </dd>
            </div>
          </dl>
        </div>

        {/* 2. Prometheus Status */}
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
              <Radio className="h-4 w-4 text-sky-600" />
              Prometheus Scraper
            </span>
            <span
              className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                live.prometheus.available
                  ? 'bg-emerald-50 text-emerald-700'
                  : 'bg-slate-100 text-slate-600'
              }`}
            >
              {live.prometheus.available ? 'Connected' : 'Unavailable'}
            </span>
          </div>
          {live.prometheus.available ? (
            <dl className="mt-4 grid grid-cols-2 gap-3 text-xs">
              <div>
                <dt className="text-slate-500">Targets Up</dt>
                <dd className="mt-0.5 text-base font-semibold text-slate-900">
                  {live.prometheus.targetsUp ?? 'No data'}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">API Req/sec</dt>
                <dd className="mt-0.5 text-base font-semibold text-slate-900">
                  {live.prometheus.scrapeRatePerSec ?? 'No data'}
                </dd>
              </div>
              <div className="col-span-2">
                <dt className="text-slate-500">Endpoint</dt>
                <dd className="mt-0.5 truncate font-mono text-xs text-slate-700">
                  {live.prometheus.url}
                </dd>
              </div>
            </dl>
          ) : (
            <div className="mt-4 rounded-lg border border-dashed border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
              <p className="font-medium text-slate-800">No data available</p>
              <p className="mt-1 text-slate-500">
                {live.prometheus.reason || 'Start Prometheus via Docker Compose to query live scrape targets.'}
              </p>
            </div>
          )}
        </div>

        {/* 3. cAdvisor Summary */}
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
              <Container className="h-4 w-4 text-navy-900" />
              Container Runtime (cAdvisor)
            </span>
            <span
              className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                live.containers.available
                  ? 'bg-emerald-50 text-emerald-700'
                  : 'bg-slate-100 text-slate-600'
              }`}
            >
              {live.containers.available ? `${live.containers.containers.length} containers` : 'Unavailable'}
            </span>
          </div>
          {live.containers.available ? (
            <dl className="mt-4 grid grid-cols-2 gap-3 text-xs">
              <div>
                <dt className="text-slate-500">Avg Container CPU</dt>
                <dd className="mt-0.5 text-base font-semibold text-slate-900">
                  {live.containers.aggregateCpuPercent !== null
                    ? `${live.containers.aggregateCpuPercent}%`
                    : 'No data'}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Avg Container Mem</dt>
                <dd className="mt-0.5 text-base font-semibold text-slate-900">
                  {live.containers.aggregateMemoryPercent !== null
                    ? `${live.containers.aggregateMemoryPercent}%`
                    : 'No data'}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Network RX</dt>
                <dd className="mt-0.5 text-sm font-medium text-slate-800">
                  {formatBytes(live.containers.aggregateNetworkRxBytes)}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Network TX</dt>
                <dd className="mt-0.5 text-sm font-medium text-slate-800">
                  {formatBytes(live.containers.aggregateNetworkTxBytes)}
                </dd>
              </div>
            </dl>
          ) : (
            <div className="mt-4 rounded-lg border border-dashed border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
              <p className="font-medium text-slate-800">No data available</p>
              <p className="mt-1 text-slate-500">
                {live.containers.reason || 'cAdvisor container metrics are available when running in Docker.'}
              </p>
            </div>
          )}
        </div>
      </section>

      {/* Historical Time-Series Charts */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="mb-4 flex items-center gap-2">
            <Cpu className="h-4 w-4 text-slate-500" />
            <h3 className="text-sm font-semibold text-slate-900">CPU Utilization History (%)</h3>
          </div>
          {chartData.length === 0 ? (
            <div className="flex h-56 items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50 text-xs text-slate-500">
              No historical metric snapshots recorded for this window yet.
            </div>
          ) : (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="time" tick={{ fontSize: 11 }} stroke="#64748b" />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} stroke="#64748b" />
                  <Tooltip />
                  <Line
                    type="monotone"
                    dataKey="cpuPercent"
                    name="Backend CPU %"
                    stroke="#0f172a"
                    strokeWidth={2}
                    dot={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="containerCpuPercent"
                    name="Container CPU %"
                    stroke="#0284c7"
                    strokeWidth={2}
                    dot={false}
                    connectNulls={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="mb-4 flex items-center gap-2">
            <HardDrive className="h-4 w-4 text-slate-500" />
            <h3 className="text-sm font-semibold text-slate-900">Memory Utilization History (%)</h3>
          </div>
          {chartData.length === 0 ? (
            <div className="flex h-56 items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50 text-xs text-slate-500">
              No historical metric snapshots recorded for this window yet.
            </div>
          ) : (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="time" tick={{ fontSize: 11 }} stroke="#64748b" />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} stroke="#64748b" />
                  <Tooltip />
                  <Area
                    type="monotone"
                    dataKey="memoryPercent"
                    name="Backend Memory %"
                    stroke="#0284c7"
                    fill="#bae6fd"
                    fillOpacity={0.35}
                  />
                  <Area
                    type="monotone"
                    dataKey="containerMemoryPercent"
                    name="Container Memory %"
                    stroke="#059669"
                    fill="#a7f3d0"
                    fillOpacity={0.25}
                    connectNulls={false}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-2">
          <div className="mb-4 flex items-center gap-2">
            <Activity className="h-4 w-4 text-slate-500" />
            <h3 className="text-sm font-semibold text-slate-900">
              API Latency (ms), Request Volume &amp; Error Rate (%)
            </h3>
          </div>
          {chartData.length === 0 ? (
            <div className="flex h-56 items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50 text-xs text-slate-500">
              No historical API performance snapshots recorded yet.
            </div>
          ) : (
            <div className="h-60">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData}>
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
                    name="Requests / min"
                    stroke="#059669"
                    strokeWidth={2}
                    dot={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="errorRatePercent"
                    name="Error Rate %"
                    stroke="#e11d48"
                    strokeWidth={2}
                    dot={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </section>

      {/* Container Breakdown Table */}
      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-4">
          <h3 className="text-sm font-semibold text-slate-900">Docker Container Metrics</h3>
          <p className="text-xs text-slate-500">
            Per-container resource breakdown reported by cAdvisor
          </p>
        </div>
        {!live.containers.available || live.containers.containers.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">
            No container metrics available. Start the containerized stack with Docker Compose to enable cAdvisor telemetry.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <tr>
                  <th className="px-5 py-3">Container</th>
                  <th className="px-4 py-3">CPU %</th>
                  <th className="px-4 py-3">Memory Used</th>
                  <th className="px-4 py-3">Memory %</th>
                  <th className="px-4 py-3">Network RX</th>
                  <th className="px-4 py-3">Network TX</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {live.containers.containers.map((c) => (
                  <tr key={c.name} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3 font-medium text-slate-900">{c.name}</td>
                    <td className="px-4 py-3 font-mono">
                      {c.cpuPercent !== null ? `${c.cpuPercent}%` : 'No data'}
                    </td>
                    <td className="px-4 py-3 font-mono">
                      {c.memoryUsageMb !== null ? `${c.memoryUsageMb} MB` : 'No data'}
                    </td>
                    <td className="px-4 py-3 font-mono">
                      {c.memoryPercent !== null ? `${c.memoryPercent}%` : 'No data'}
                    </td>
                    <td className="px-4 py-3 font-mono">{formatBytes(c.networkRxBytes)}</td>
                    <td className="px-4 py-3 font-mono">{formatBytes(c.networkTxBytes)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
