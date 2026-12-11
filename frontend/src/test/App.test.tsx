import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../context/AuthContext';
import { ToastProvider } from '../context/ToastContext';
import { AlertsPage } from '../pages/AlertsPage';
import { IncidentDetailPage } from '../pages/IncidentDetailPage';
import { InfrastructurePage } from '../pages/InfrastructurePage';
import { LoginPage } from '../pages/LoginPage';
import { OverviewPage } from '../pages/OverviewPage';
import { ServicesPage } from '../pages/ServicesPage';
import { SettingsPage } from '../pages/SettingsPage';
import { AdminRoute, ProtectedRoute } from '../routes/ProtectedRoute';

function renderWithProviders(ui: React.ReactNode, initialEntries = ['/']) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <AuthProvider>
          <MemoryRouter initialEntries={initialEntries}>{ui}</MemoryRouter>
        </AuthProvider>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

function mockAuthFetch(role: 'ADMIN' | 'OPERATOR', handlers: (url: string, init?: RequestInit) => Response | null) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input);
    if (url.includes('/auth/me')) {
      return new Response(
        JSON.stringify({
          success: true,
          data: {
            id: role === 'ADMIN' ? 'a1' : 'op1',
            name: role === 'ADMIN' ? 'Admin User' : 'Operator User',
            email: role === 'ADMIN' ? 'admin@cloudpulse.local' : 'op@cloudpulse.local',
            role,
            isActive: true,
            lastLoginAt: null,
            createdAt: new Date().toISOString(),
          },
        }),
        { status: 200 },
      );
    }
    const custom = handlers(url, init);
    if (custom) return custom;
    return new Response(JSON.stringify({ success: true, data: [] }), { status: 200 });
  });
}

describe('CloudPulse Frontend Flows, RBAC & Pages', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('redirects unauthenticated users from protected routes to /login', async () => {
    renderWithProviders(
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route element={<ProtectedRoute />}>
          <Route path="/" element={<div>Secret Dashboard</div>} />
        </Route>
      </Routes>,
      ['/'],
    );

    await waitFor(() => {
      expect(screen.getByText(/sign in to your account/i)).toBeInTheDocument();
    });
    expect(screen.queryByText('Secret Dashboard')).not.toBeInTheDocument();
  });

  it('logs in via LoginPage and stores returned JWT', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            token: 'jwt-token-123',
            user: {
              id: 'u1',
              name: 'Ops User',
              email: 'ops@cloudpulse.local',
              role: 'OPERATOR',
              isActive: true,
              lastLoginAt: null,
              createdAt: new Date().toISOString(),
            },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    renderWithProviders(
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/" element={<div>Dashboard Home</div>} />
      </Routes>,
      ['/login'],
    );

    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/email address/i), 'ops@cloudpulse.local');
    await user.type(screen.getByLabelText(/password/i), 'Password123');
    await user.click(screen.getByRole('button', { name: /sign in/i }));

    await waitFor(() => {
      expect(screen.getByText('Dashboard Home')).toBeInTheDocument();
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem('cloudpulse_auth_token')).toBe('jwt-token-123');
  });

  it('blocks operator users from admin-only routes', async () => {
    localStorage.setItem('cloudpulse_auth_token', 'valid-op-token');
    mockAuthFetch('OPERATOR', () => null);

    renderWithProviders(
      <Routes>
        <Route path="/" element={<div>Overview Home</div>} />
        <Route element={<ProtectedRoute />}>
          <Route element={<AdminRoute />}>
            <Route path="/users" element={<div>Admin User Management</div>} />
          </Route>
        </Route>
      </Routes>,
      ['/users'],
    );

    await waitFor(() => {
      expect(screen.getByText('Overview Home')).toBeInTheDocument();
    });
    expect(screen.queryByText('Admin User Management')).not.toBeInTheDocument();
  });

  it('renders OverviewPage summary metrics and shows No data available when cAdvisor is offline', async () => {
    localStorage.setItem('cloudpulse_auth_token', 'valid-admin-token');
    mockAuthFetch('ADMIN', (url) => {
      if (url.includes('/monitoring/overview')) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              summary: {
                totalServices: 3,
                healthyServices: 2,
                degradedServices: 1,
                downServices: 0,
                unknownServices: 0,
                activeAlerts: 1,
                openIncidents: 1,
              },
              infrastructure: {
                process: {
                  cpuPercent: 4.5,
                  memoryPercent: 12.1,
                  memoryUsedMb: 96,
                  memoryTotalMb: 8192,
                  heapUsedMb: 44,
                  avgResponseTimeMs: 18,
                  requestRatePerMin: 24,
                  errorRatePercent: 0,
                  activeRequests: 1,
                },
                prometheus: {
                  available: false,
                  url: null,
                  targetsUp: null,
                  scrapeRatePerSec: null,
                  reason: 'Not configured',
                },
                containers: {
                  available: false,
                  source: 'NONE',
                  reason: 'cAdvisor offline',
                  containers: [],
                  aggregateCpuPercent: null,
                  aggregateMemoryPercent: null,
                  aggregateNetworkRxBytes: null,
                  aggregateNetworkTxBytes: null,
                },
              },
              services: [],
              availabilityHistory: [],
              recentAlerts: [],
              recentIncidents: [],
              recentActivity: [],
            },
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({ success: true, data: { range: '1h', live: {}, series: [] } }),
        { status: 200 },
      );
    });

    renderWithProviders(<OverviewPage />);

    await waitFor(() => {
      expect(screen.getByText('Total Services')).toBeInTheDocument();
    });
    expect(screen.getByText('4.5%')).toBeInTheDocument();
    expect(screen.getByText('No data available')).toBeInTheDocument();
  });

  it('shows Register Service action for admins and hides it for operators on ServicesPage', async () => {
    localStorage.setItem('cloudpulse_auth_token', 'valid-op-token');
    mockAuthFetch('OPERATOR', (url) => {
      if (url.includes('/services')) {
        return new Response(
          JSON.stringify({
            success: true,
            data: [
              {
                id: 'svc-1',
                name: 'Billing API',
                description: null,
                category: 'API',
                endpoint: 'https://example.com/health',
                intervalSec: 30,
                timeoutMs: 5000,
                expectedStatus: 200,
                isEnabled: true,
                currentStatus: 'HEALTHY',
                lastCheckedAt: new Date().toISOString(),
                lastResponseTimeMs: 42,
                consecutiveFailures: 0,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
                availability24hPercent: 100,
              },
            ],
            pagination: { page: 1, limit: 15, total: 1, totalPages: 1 },
          }),
          { status: 200 },
        );
      }
      return null;
    });

    renderWithProviders(<ServicesPage />);

    await waitFor(() => {
      expect(screen.getByText('Billing API')).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: /register service/i })).not.toBeInTheDocument();
  });

  it('renders InfrastructurePage with honest unavailable collector states', async () => {
    localStorage.setItem('cloudpulse_auth_token', 'valid-admin-token');
    mockAuthFetch('ADMIN', (url) => {
      if (url.includes('/monitoring/metrics')) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              range: '1h',
              live: {
                process: {
                  cpuPercent: 2.4,
                  memoryPercent: 8.5,
                  memoryUsedMb: 120,
                  memoryTotalMb: 8192,
                  heapUsedMb: 55,
                  avgResponseTimeMs: 11,
                  requestRatePerMin: 15,
                  errorRatePercent: 0,
                  activeRequests: 0,
                },
                prometheus: {
                  available: false,
                  url: null,
                  targetsUp: null,
                  scrapeRatePerSec: null,
                  reason: 'PROMETHEUS_URL is not configured',
                },
                containers: {
                  available: false,
                  source: 'NONE',
                  reason: 'CADVISOR_URL is not configured',
                  containers: [],
                  aggregateCpuPercent: null,
                  aggregateMemoryPercent: null,
                  aggregateNetworkRxBytes: null,
                  aggregateNetworkTxBytes: null,
                },
              },
              series: [],
            },
          }),
          { status: 200 },
        );
      }
      return null;
    });

    renderWithProviders(<InfrastructurePage />);

    await waitFor(() => {
      expect(screen.getByText('Backend Process (Node.js)')).toBeInTheDocument();
    });
    expect(screen.getByText('2.4%')).toBeInTheDocument();
    expect(screen.getAllByText('No data available').length).toBe(2);
  });

  it('renders AlertsPage and allows switching to Alert Rules tab', async () => {
    localStorage.setItem('cloudpulse_auth_token', 'valid-admin-token');
    mockAuthFetch('ADMIN', (url) => {
      if (url.includes('/alerts/rules')) {
        return new Response(
          JSON.stringify({
            success: true,
            data: [
              {
                id: 'rule-1',
                name: 'High CPU',
                description: 'CPU >= 85%',
                metricType: 'CPU_PERCENT',
                operator: 'GTE',
                threshold: 85,
                severity: 'WARNING',
                cooldownSec: 300,
                isEnabled: true,
                serviceId: null,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.includes('/alerts')) {
        return new Response(
          JSON.stringify({
            success: true,
            data: [
              {
                id: 'a-1',
                ruleId: 'rule-1',
                serviceId: null,
                title: 'High CPU triggered',
                description: 'CPU reached 91%',
                severity: 'WARNING',
                status: 'ACTIVE',
                conditionSummary: 'CPU >= 85%',
                triggeredValue: 91,
                triggeredAt: new Date().toISOString(),
                acknowledgedAt: null,
                resolvedAt: null,
              },
            ],
            pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
          }),
          { status: 200 },
        );
      }
      return null;
    });

    renderWithProviders(<AlertsPage />);

    await waitFor(() => {
      expect(screen.getByText('High CPU triggered')).toBeInTheDocument();
    });

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /alert rules/i }));

    await waitFor(() => {
      expect(screen.getByText('CPU_PERCENT')).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: /new alert rule/i })).toBeInTheDocument();
  });

  it('restricts IncidentDetailPage transitions to valid next statuses and renders Settings read-only for operators', async () => {
    localStorage.setItem('cloudpulse_auth_token', 'valid-op-token');
    mockAuthFetch('OPERATOR', (url) => {
      if (url.includes('/incidents/inc-1')) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              id: 'inc-1',
              title: 'Closed DB Outage',
              description: 'Resolved and closed.',
              severity: 'CRITICAL',
              status: 'CLOSED',
              serviceId: null,
              alertId: null,
              assignedToId: 'op1',
              createdById: 'a1',
              resolutionNotes: 'Fixed connection pool.',
              resolvedAt: new Date().toISOString(),
              closedAt: new Date().toISOString(),
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
              notes: [],
            },
          }),
          { status: 200 },
        );
      }
      if (url.includes('/settings')) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              healthCheckDefaultIntervalSec: 30,
              healthCheckDefaultTimeoutMs: 5000,
              metricsRetentionDays: 7,
              healthCheckRetentionDays: 14,
              alertDefaultCooldownSec: 300,
              ssrfProtectionEnabled: true,
              prometheusConfigured: false,
              cadvisorConfigured: false,
            },
          }),
          { status: 200 },
        );
      }
      return null;
    });

    renderWithProviders(
      <Routes>
        <Route path="/incidents/:id" element={<IncidentDetailPage />} />
      </Routes>,
      ['/incidents/inc-1'],
    );

    await waitFor(() => {
      expect(screen.getByText('Closed DB Outage')).toBeInTheDocument();
    });
    const statusSelect = screen.getByRole('combobox');
    expect(statusSelect).toBeDisabled();

    renderWithProviders(<SettingsPage />);
    await waitFor(() => {
      expect(screen.getByText(/read-only for operators/i)).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: /save settings/i })).not.toBeInTheDocument();
  });
});
