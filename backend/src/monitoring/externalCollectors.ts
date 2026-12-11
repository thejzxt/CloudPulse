import { getEnv } from '../config/env';

export interface ContainerMetricsSummary {
  available: boolean;
  source: 'CADVISOR' | 'PROMETHEUS' | 'NONE';
  reason?: string;
  containers: Array<{
    name: string;
    cpuPercent: number | null;
    memoryUsageMb: number | null;
    memoryLimitMb: number | null;
    memoryPercent: number | null;
    networkRxBytes: number | null;
    networkTxBytes: number | null;
  }>;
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

interface PromQueryResponse {
  status: string;
  data?: {
    resultType: string;
    result: Array<{
      metric: Record<string, string>;
      value: [number, string];
    }>;
  };
}

async function queryPrometheusInstant(
  baseUrl: string,
  promQl: string,
): Promise<PromQueryResponse['data'] | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 2500);
  try {
    const url = new URL('/api/v1/query', baseUrl);
    url.searchParams.set('query', promQl);
    const res = await fetch(url.toString(), { signal: controller.signal });
    if (!res.ok) return null;
    const json = (await res.json()) as PromQueryResponse;
    if (json.status !== 'success' || !json.data) return null;
    return json.data;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export async function fetchPrometheusSummary(): Promise<PrometheusStatusSummary> {
  const promUrl = getEnv().PROMETHEUS_URL;
  if (!promUrl) {
    return {
      available: false,
      url: null,
      targetsUp: null,
      scrapeRatePerSec: null,
      reason: 'PROMETHEUS_URL is not configured',
    };
  }

  const upData = await queryPrometheusInstant(promUrl, 'sum(up)');
  if (!upData) {
    return {
      available: false,
      url: promUrl,
      targetsUp: null,
      scrapeRatePerSec: null,
      reason: 'Prometheus endpoint is unreachable',
    };
  }

  const targetsUp = upData.result[0] ? Number(upData.result[0].value[1]) : 0;
  const rateData = await queryPrometheusInstant(
    promUrl,
    'sum(rate(cloudpulse_http_requests_total[1m]))',
  );
  const scrapeRatePerSec =
    rateData && rateData.result[0] ? Number(Number(rateData.result[0].value[1]).toFixed(3)) : null;

  return {
    available: true,
    url: promUrl,
    targetsUp,
    scrapeRatePerSec,
  };
}

interface CAdvisorStat {
  timestamp: string;
  cpu?: { usage?: { total?: number } };
  memory?: { usage?: number };
  network?: { rx_bytes?: number; tx_bytes?: number };
}

interface CAdvisorContainer {
  name: string;
  aliases?: string[];
  spec?: { memory?: { limit?: number } };
  stats?: CAdvisorStat[];
}

export async function fetchContainerMetrics(): Promise<ContainerMetricsSummary> {
  const env = getEnv();
  const cadvisorUrl = env.CADVISOR_URL;

  if (!cadvisorUrl) {
    return {
      available: false,
      source: 'NONE',
      reason: 'CADVISOR_URL is not configured',
      containers: [],
      aggregateCpuPercent: null,
      aggregateMemoryPercent: null,
      aggregateNetworkRxBytes: null,
      aggregateNetworkTxBytes: null,
    };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 2500);
  try {
    const url = new URL('/api/v1.3/docker', cadvisorUrl);
    const res = await fetch(url.toString(), { signal: controller.signal });
    if (!res.ok) {
      throw new Error(`cAdvisor returned HTTP ${res.status}`);
    }

    const payload = (await res.json()) as Record<string, CAdvisorContainer>;
    const containers = Object.values(payload)
      .filter((c) => c.stats && c.stats.length >= 2)
      .map((c) => {
        const stats = c.stats!;
        const latest = stats[stats.length - 1];
        const prev = stats[stats.length - 2];

        let cpuPercent: number | null = null;
        if (latest.cpu?.usage?.total !== undefined && prev.cpu?.usage?.total !== undefined) {
          const dtNs =
            (new Date(latest.timestamp).getTime() - new Date(prev.timestamp).getTime()) * 1_000_000;
          const dCpuNs = latest.cpu.usage.total - prev.cpu.usage.total;
          if (dtNs > 0 && dCpuNs >= 0) {
            cpuPercent = Number(Math.min(100, (dCpuNs / dtNs) * 100).toFixed(2));
          }
        }

        const memBytes = latest.memory?.usage ?? null;
        const limitBytes = c.spec?.memory?.limit;
        const reasonableLimit =
          limitBytes && limitBytes > 0 && limitBytes < 1e15 ? limitBytes : null;

        const memoryUsageMb =
          memBytes !== null ? Number((memBytes / (1024 * 1024)).toFixed(2)) : null;
        const memoryLimitMb =
          reasonableLimit !== null ? Number((reasonableLimit / (1024 * 1024)).toFixed(2)) : null;
        const memoryPercent =
          memBytes !== null && reasonableLimit !== null
            ? Number(((memBytes / reasonableLimit) * 100).toFixed(2))
            : null;

        return {
          name: c.aliases?.[0] ?? c.name,
          cpuPercent,
          memoryUsageMb,
          memoryLimitMb,
          memoryPercent,
          networkRxBytes: latest.network?.rx_bytes ?? null,
          networkTxBytes: latest.network?.tx_bytes ?? null,
        };
      });

    const cpuValues = containers
      .map((c) => c.cpuPercent)
      .filter((v): v is number => v !== null);
    const memValues = containers
      .map((c) => c.memoryPercent)
      .filter((v): v is number => v !== null);
    const rxValues = containers
      .map((c) => c.networkRxBytes)
      .filter((v): v is number => v !== null);
    const txValues = containers
      .map((c) => c.networkTxBytes)
      .filter((v): v is number => v !== null);

    return {
      available: true,
      source: 'CADVISOR',
      containers,
      aggregateCpuPercent: cpuValues.length
        ? Number((cpuValues.reduce((a, b) => a + b, 0) / cpuValues.length).toFixed(2))
        : null,
      aggregateMemoryPercent: memValues.length
        ? Number((memValues.reduce((a, b) => a + b, 0) / memValues.length).toFixed(2))
        : null,
      aggregateNetworkRxBytes: rxValues.length ? rxValues.reduce((a, b) => a + b, 0) : null,
      aggregateNetworkTxBytes: txValues.length ? txValues.reduce((a, b) => a + b, 0) : null,
    };
  } catch {
    return {
      available: false,
      source: 'CADVISOR',
      reason: 'cAdvisor endpoint is unreachable',
      containers: [],
      aggregateCpuPercent: null,
      aggregateMemoryPercent: null,
      aggregateNetworkRxBytes: null,
      aggregateNetworkTxBytes: null,
    };
  } finally {
    clearTimeout(timeout);
  }
}
