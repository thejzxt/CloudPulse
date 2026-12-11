import { FormEvent, useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Save, Shield } from 'lucide-react';
import { ErrorState, LoadingState } from '../components/ui/States';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { ApiError, apiRequest } from '../services/apiClient';
import { PlatformSettings } from '../types/api';

export function SettingsPage() {
  const { isAdmin } = useAuth();
  const { addToast } = useToast();
  const queryClient = useQueryClient();

  const settingsQuery = useQuery({
    queryKey: ['platform-settings'],
    queryFn: () => apiRequest<{ success: boolean; data: PlatformSettings }>('/settings'),
  });

  const [intervalSec, setIntervalSec] = useState(30);
  const [timeoutMs, setTimeoutMs] = useState(5000);
  const [metricsRetentionDays, setMetricsRetentionDays] = useState(7);
  const [healthCheckRetentionDays, setHealthCheckRetentionDays] = useState(14);
  const [alertDefaultCooldownSec, setAlertDefaultCooldownSec] = useState(300);

  useEffect(() => {
    if (settingsQuery.data?.data) {
      const s = settingsQuery.data.data;
      setIntervalSec(s.healthCheckDefaultIntervalSec);
      setTimeoutMs(s.healthCheckDefaultTimeoutMs);
      setMetricsRetentionDays(s.metricsRetentionDays);
      setHealthCheckRetentionDays(s.healthCheckRetentionDays);
      setAlertDefaultCooldownSec(s.alertDefaultCooldownSec);
    }
  }, [settingsQuery.data]);

  const updateMutation = useMutation({
    mutationFn: () =>
      apiRequest('/settings', {
        method: 'PUT',
        body: {
          healthCheckDefaultIntervalSec: intervalSec,
          healthCheckDefaultTimeoutMs: timeoutMs,
          metricsRetentionDays,
          healthCheckRetentionDays,
          alertDefaultCooldownSec,
        },
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['platform-settings'] });
      addToast({ title: 'Platform settings saved', variant: 'success' });
    },
    onError: (err) => {
      addToast({
        title: 'Failed to save settings',
        description: err instanceof ApiError ? err.message : undefined,
        variant: 'error',
      });
    },
  });

  if (settingsQuery.isLoading) {
    return <LoadingState label="Loading platform settings..." />;
  }

  if (settingsQuery.isError || !settingsQuery.data) {
    return (
      <ErrorState
        message={
          settingsQuery.error instanceof Error
            ? settingsQuery.error.message
            : 'Failed to load settings'
        }
        onRetry={() => void settingsQuery.refetch()}
      />
    );
  }

  const settings = settingsQuery.data.data;

  return (
    <div className="max-w-3xl space-y-6">
      <form
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          updateMutation.mutate();
        }}
        className="rounded-xl border border-slate-200 bg-white p-6 space-y-5"
      >
        <div>
          <h2 className="text-sm font-semibold text-slate-900">
            Monitoring &amp; Retention Configuration
          </h2>
          <p className="text-xs text-slate-500">
            Configure default health-check parameters and database retention policies.
            {!isAdmin && ' (Read-only for Operators)'}
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-medium text-slate-700">
              Default Check Interval (seconds)
            </label>
            <input
              type="number"
              min={10}
              max={3600}
              disabled={!isAdmin}
              value={intervalSec}
              onChange={(e) => setIntervalSec(Number(e.target.value))}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">
              Default Request Timeout (ms)
            </label>
            <input
              type="number"
              min={500}
              max={30000}
              disabled={!isAdmin}
              value={timeoutMs}
              onChange={(e) => setTimeoutMs(Number(e.target.value))}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">
              Metrics Snapshot Retention (days)
            </label>
            <input
              type="number"
              min={1}
              max={365}
              disabled={!isAdmin}
              value={metricsRetentionDays}
              onChange={(e) => setMetricsRetentionDays(Number(e.target.value))}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">
              Health-Check Log Retention (days)
            </label>
            <input
              type="number"
              min={1}
              max={365}
              disabled={!isAdmin}
              value={healthCheckRetentionDays}
              onChange={(e) => setHealthCheckRetentionDays(Number(e.target.value))}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">
              Default Alert Cooldown (seconds)
            </label>
            <input
              type="number"
              min={30}
              max={86400}
              disabled={!isAdmin}
              value={alertDefaultCooldownSec}
              onChange={(e) => setAlertDefaultCooldownSec(Number(e.target.value))}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
            />
          </div>
        </div>

        {isAdmin && (
          <div className="flex justify-end border-t border-slate-100 pt-4">
            <button
              type="submit"
              disabled={updateMutation.isPending}
              className="inline-flex items-center gap-1.5 rounded-lg bg-navy-900 px-4 py-2 text-xs font-semibold text-white hover:bg-navy-800 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              {updateMutation.isPending ? 'Saving...' : 'Save Settings'}
            </button>
          </div>
        )}
      </form>

      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex items-center gap-2">
          <Shield className="h-4 w-4 text-navy-900" />
          <h3 className="text-sm font-semibold text-slate-900">
            Security &amp; Integration Environment Status
          </h3>
        </div>
        <dl className="mt-4 grid grid-cols-1 gap-3 text-xs sm:grid-cols-3">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <dt className="text-slate-500">SSRF Protection</dt>
            <dd className="mt-1 font-semibold text-slate-900">
              {settings.ssrfProtectionEnabled ? 'Enforced (Private IPs Blocked)' : 'Relaxed'}
            </dd>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <dt className="text-slate-500">Prometheus URL</dt>
            <dd className="mt-1 font-semibold text-slate-900">
              {settings.prometheusConfigured ? 'Configured' : 'Not configured'}
            </dd>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <dt className="text-slate-500">cAdvisor URL</dt>
            <dd className="mt-1 font-semibold text-slate-900">
              {settings.cadvisorConfigured ? 'Configured' : 'Not configured'}
            </dd>
          </div>
        </dl>
      </div>
    </div>
  );
}
