import { FormEvent, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Check, CheckCircle2, Flame, Pencil, Plus, Trash2 } from 'lucide-react';
import { AlertStatusBadge, SeverityBadge } from '../components/ui/Badges';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { Modal } from '../components/ui/Modal';
import { Pagination } from '../components/ui/Pagination';
import { EmptyState, ErrorState, LoadingState } from '../components/ui/States';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { ApiError, apiRequest } from '../services/apiClient';
import {
  Alert,
  AlertMetricType,
  AlertRule,
  AlertStatus,
  ComparisonOperator,
  PaginationMeta,
  Service,
  Severity,
} from '../types/api';
import { formatDateTime } from '../utils/formatters';

interface AlertsResponse {
  success: boolean;
  data: Alert[];
  pagination: PaginationMeta;
}

interface RuleFormState {
  name: string;
  description: string;
  metricType: AlertMetricType;
  operator: ComparisonOperator;
  threshold: number;
  severity: Severity;
  cooldownSec: number;
  isEnabled: boolean;
  serviceId: string;
}

const DEFAULT_RULE_FORM: RuleFormState = {
  name: '',
  description: '',
  metricType: 'CPU_PERCENT',
  operator: 'GTE',
  threshold: 80,
  severity: 'WARNING',
  cooldownSec: 300,
  isEnabled: true,
  serviceId: '',
};

export function AlertsPage() {
  const { isAdmin } = useAuth();
  const { addToast } = useToast();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const [tab, setTab] = useState<'alerts' | 'rules'>('alerts');
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [severityFilter, setSeverityFilter] = useState<string>('');

  const [ruleModalOpen, setRuleModalOpen] = useState(false);
  const [editingRule, setEditingRule] = useState<AlertRule | null>(null);
  const [ruleForm, setRuleForm] = useState<RuleFormState>(DEFAULT_RULE_FORM);
  const [ruleError, setRuleError] = useState<string | null>(null);
  const [deleteRuleTarget, setDeleteRuleTarget] = useState<AlertRule | null>(null);

  const [incidentModalAlert, setIncidentModalAlert] = useState<Alert | null>(null);
  const [incidentTitle, setIncidentTitle] = useState('');
  const [incidentDesc, setIncidentDesc] = useState('');
  const [incidentError, setIncidentError] = useState<string | null>(null);

  const alertsQuery = useQuery({
    queryKey: ['alerts', { page, statusFilter, severityFilter }],
    queryFn: () =>
      apiRequest<AlertsResponse>('/alerts', {
        query: {
          page,
          limit: 20,
          status: statusFilter || undefined,
          severity: severityFilter || undefined,
        },
      }),
  });

  const rulesQuery = useQuery({
    queryKey: ['alert-rules'],
    queryFn: () => apiRequest<{ success: boolean; data: AlertRule[] }>('/alerts/rules'),
  });

  const servicesQuery = useQuery({
    queryKey: ['services', 'all-for-select'],
    queryFn: () => apiRequest<{ success: boolean; data: Service[] }>('/services', { query: { limit: 100 } }),
  });

  const ackMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/alerts/${id}/acknowledge`, { method: 'PATCH' }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['alerts'] });
      void queryClient.invalidateQueries({ queryKey: ['monitoring-overview'] });
      addToast({ title: 'Alert acknowledged', variant: 'success' });
    },
    onError: (err) => {
      addToast({
        title: 'Acknowledge failed',
        description: err instanceof ApiError ? err.message : undefined,
        variant: 'error',
      });
    },
  });

  const resolveMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/alerts/${id}/resolve`, { method: 'PATCH' }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['alerts'] });
      void queryClient.invalidateQueries({ queryKey: ['monitoring-overview'] });
      addToast({ title: 'Alert resolved', variant: 'success' });
    },
    onError: (err) => {
      addToast({
        title: 'Resolve failed',
        description: err instanceof ApiError ? err.message : undefined,
        variant: 'error',
      });
    },
  });

  const saveRuleMutation = useMutation({
    mutationFn: (payload: RuleFormState) => {
      const body = {
        ...payload,
        serviceId: payload.serviceId || null,
      };
      if (editingRule) {
        return apiRequest(`/alerts/rules/${editingRule.id}`, { method: 'PUT', body });
      }
      return apiRequest('/alerts/rules', { method: 'POST', body });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['alert-rules'] });
      addToast({
        title: editingRule ? 'Alert rule updated' : 'Alert rule created',
        variant: 'success',
      });
      setRuleModalOpen(false);
      setEditingRule(null);
      setRuleForm(DEFAULT_RULE_FORM);
      setRuleError(null);
    },
    onError: (err) => {
      setRuleError(err instanceof ApiError ? err.message : 'Unable to save alert rule');
    },
  });

  const deleteRuleMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/alerts/rules/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['alert-rules'] });
      addToast({ title: 'Alert rule deleted', variant: 'success' });
      setDeleteRuleTarget(null);
    },
  });

  const createIncidentMutation = useMutation({
    mutationFn: (alert: Alert) =>
      apiRequest<{ success: boolean; data: { id: string } }>('/incidents', {
        method: 'POST',
        body: {
          title: incidentTitle,
          description: incidentDesc,
          severity: alert.severity,
          serviceId: alert.serviceId,
          alertId: alert.id,
        },
      }),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ['incidents'] });
      void queryClient.invalidateQueries({ queryKey: ['monitoring-overview'] });
      addToast({ title: 'Incident created from alert', variant: 'success' });
      setIncidentModalAlert(null);
      setIncidentError(null);
      navigate(`/incidents/${res.data.id}`);
    },
    onError: (err) => {
      const msg = err instanceof ApiError ? err.message : 'Unable to create incident';
      setIncidentError(msg);
      addToast({
        title: 'Failed to create incident',
        description: msg,
        variant: 'error',
      });
    },
  });

  const openCreateRuleModal = () => {
    setEditingRule(null);
    setRuleForm(DEFAULT_RULE_FORM);
    setRuleError(null);
    setRuleModalOpen(true);
  };

  const openEditRuleModal = (rule: AlertRule) => {
    setEditingRule(rule);
    setRuleForm({
      name: rule.name,
      description: rule.description ?? '',
      metricType: rule.metricType,
      operator: rule.operator,
      threshold: rule.threshold,
      severity: rule.severity,
      cooldownSec: rule.cooldownSec,
      isEnabled: rule.isEnabled,
      serviceId: rule.serviceId ?? '',
    });
    setRuleError(null);
    setRuleModalOpen(true);
  };

  const openIncidentFromAlert = (alert: Alert) => {
    setIncidentModalAlert(alert);
    setIncidentTitle(alert.title);
    setIncidentDesc(`${alert.description}\n\nCondition: ${alert.conditionSummary}`);
    setIncidentError(null);
  };

  return (
    <div className="space-y-5">
      {/* Tabs & Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-5 py-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setTab('alerts')}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold ${
              tab === 'alerts'
                ? 'bg-navy-900 text-white'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            Alert Events
          </button>
          <button
            type="button"
            onClick={() => setTab('rules')}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold ${
              tab === 'rules'
                ? 'bg-navy-900 text-white'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            Alert Rules ({rulesQuery.data?.data.length ?? 0})
          </button>
        </div>

        {tab === 'alerts' ? (
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700"
            >
              <option value="">All Statuses</option>
              {(['ACTIVE', 'ACKNOWLEDGED', 'RESOLVED'] as AlertStatus[]).map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
            <select
              value={severityFilter}
              onChange={(e) => {
                setSeverityFilter(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700"
            >
              <option value="">All Severities</option>
              {(['CRITICAL', 'WARNING', 'INFO'] as Severity[]).map((sev) => (
                <option key={sev} value={sev}>
                  {sev}
                </option>
              ))}
            </select>
          </div>
        ) : (
          isAdmin && (
            <button
              type="button"
              onClick={openCreateRuleModal}
              className="inline-flex items-center gap-1.5 rounded-lg bg-navy-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-navy-800"
            >
              <Plus className="h-4 w-4" />
              New Alert Rule
            </button>
          )
        )}
      </div>

      {/* Tab 1: Alerts */}
      {tab === 'alerts' && (
        <>
          {alertsQuery.isLoading ? (
            <LoadingState label="Loading alerts..." />
          ) : alertsQuery.isError || !alertsQuery.data ? (
            <ErrorState
              message={
                alertsQuery.error instanceof Error
                  ? alertsQuery.error.message
                  : 'Failed to load alerts.'
              }
              onRetry={() => void alertsQuery.refetch()}
            />
          ) : alertsQuery.data.data.length === 0 ? (
            <EmptyState
              icon={<AlertTriangle className="h-5 w-5" />}
              title="No alerts found"
              description="Alerts are automatically triggered when monitored services fail health checks or exceed configured metric thresholds."
            />
          ) : (
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                    <tr>
                      <th className="px-5 py-3">Alert</th>
                      <th className="px-4 py-3">Severity</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Service</th>
                      <th className="px-4 py-3">Triggered</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {alertsQuery.data.data.map((alert) => (
                      <tr key={alert.id} className="hover:bg-slate-50/70">
                        <td className="px-5 py-3.5">
                          <p className="font-semibold text-slate-900">{alert.title}</p>
                          <p className="mt-0.5 text-xs text-slate-500">{alert.conditionSummary}</p>
                        </td>
                        <td className="px-4 py-3.5">
                          <SeverityBadge severity={alert.severity} />
                        </td>
                        <td className="px-4 py-3.5">
                          <AlertStatusBadge status={alert.status} />
                        </td>
                        <td className="px-4 py-3.5 text-xs text-slate-600">
                          {alert.service?.name ?? 'Infrastructure (Global)'}
                        </td>
                        <td className="px-4 py-3.5 text-xs text-slate-500">
                          {formatDateTime(alert.triggeredAt)}
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="flex items-center justify-end gap-1.5">
                            {alert.status === 'ACTIVE' && (
                              <button
                                type="button"
                                onClick={() => ackMutation.mutate(alert.id)}
                                className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                              >
                                <Check className="h-3 w-3" />
                                Ack
                              </button>
                            )}
                            {alert.status !== 'RESOLVED' && (
                              <button
                                type="button"
                                onClick={() => resolveMutation.mutate(alert.id)}
                                className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-100"
                              >
                                <CheckCircle2 className="h-3 w-3" />
                                Resolve
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openIncidentFromAlert(alert)}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-navy-900 hover:bg-slate-100"
                            >
                              <Flame className="h-3 w-3 text-amber-600" />
                              Incident
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination pagination={alertsQuery.data.pagination} onPageChange={setPage} />
            </div>
          )}
        </>
      )}

      {/* Tab 2: Alert Rules */}
      {tab === 'rules' && (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          {rulesQuery.isLoading ? (
            <LoadingState label="Loading alert rules..." />
          ) : !rulesQuery.data || rulesQuery.data.data.length === 0 ? (
            <EmptyState
              title="No alert rules configured"
              description="Create threshold rules for service availability, latency, CPU, memory, or error rates."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <tr>
                    <th className="px-5 py-3">Rule Name</th>
                    <th className="px-4 py-3">Metric</th>
                    <th className="px-4 py-3">Condition</th>
                    <th className="px-4 py-3">Severity</th>
                    <th className="px-4 py-3">Scope</th>
                    <th className="px-4 py-3">State</th>
                    {isAdmin && <th className="px-4 py-3 text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {rulesQuery.data.data.map((rule) => (
                    <tr key={rule.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3.5">
                        <p className="font-semibold text-slate-900">{rule.name}</p>
                        {rule.description && (
                          <p className="mt-0.5 text-slate-500">{rule.description}</p>
                        )}
                      </td>
                      <td className="px-4 py-3.5 font-mono text-slate-700">{rule.metricType}</td>
                      <td className="px-4 py-3.5 font-mono text-slate-700">
                        {rule.operator} {rule.threshold}
                      </td>
                      <td className="px-4 py-3.5">
                        <SeverityBadge severity={rule.severity} />
                      </td>
                      <td className="px-4 py-3.5 text-slate-600">
                        {rule.service?.name ?? 'All / Global'}
                      </td>
                      <td className="px-4 py-3.5">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                            rule.isEnabled
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          {rule.isEnabled ? 'Enabled' : 'Disabled'}
                        </span>
                      </td>
                      {isAdmin && (
                        <td className="px-4 py-3.5 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditRuleModal(rule)}
                              className="rounded-md border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100"
                              title="Edit rule"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteRuleTarget(rule)}
                              className="rounded-md border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50"
                              title="Delete rule"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Rule Modal */}
      <Modal
        isOpen={ruleModalOpen}
        onClose={() => setRuleModalOpen(false)}
        title={editingRule ? 'Edit Alert Rule' : 'Create Alert Rule'}
      >
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            setRuleError(null);
            saveRuleMutation.mutate(ruleForm);
          }}
          className="space-y-4"
        >
          {ruleError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
              {ruleError}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700">Rule Name</label>
            <input
              type="text"
              required
              value={ruleForm.name}
              onChange={(e) => setRuleForm({ ...ruleForm, name: e.target.value })}
              placeholder="High Service Latency"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700">Metric Type</label>
              <select
                value={ruleForm.metricType}
                onChange={(e) =>
                  setRuleForm({ ...ruleForm, metricType: e.target.value as AlertMetricType })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="SERVICE_DOWN">SERVICE_DOWN</option>
                <option value="RESPONSE_TIME_MS">RESPONSE_TIME_MS</option>
                <option value="CPU_PERCENT">CPU_PERCENT</option>
                <option value="MEMORY_PERCENT">MEMORY_PERCENT</option>
                <option value="ERROR_RATE_PERCENT">ERROR_RATE_PERCENT</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Severity</label>
              <select
                value={ruleForm.severity}
                onChange={(e) => setRuleForm({ ...ruleForm, severity: e.target.value as Severity })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="CRITICAL">CRITICAL</option>
                <option value="WARNING">WARNING</option>
                <option value="INFO">INFO</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700">Operator</label>
              <select
                value={ruleForm.operator}
                onChange={(e) =>
                  setRuleForm({ ...ruleForm, operator: e.target.value as ComparisonOperator })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="GTE">&gt;=</option>
                <option value="GT">&gt;</option>
                <option value="LTE">&lt;=</option>
                <option value="LT">&lt;</option>
                <option value="EQ">==</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Threshold</label>
              <input
                type="number"
                step="any"
                min={0}
                required
                value={ruleForm.threshold}
                onChange={(e) => setRuleForm({ ...ruleForm, threshold: Number(e.target.value) })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Cooldown (s)</label>
              <input
                type="number"
                min={30}
                max={86400}
                required
                value={ruleForm.cooldownSec}
                onChange={(e) => setRuleForm({ ...ruleForm, cooldownSec: Number(e.target.value) })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">Target Service (optional)</label>
            <select
              value={ruleForm.serviceId}
              onChange={(e) => setRuleForm({ ...ruleForm, serviceId: e.target.value })}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="">Global / All Services</option>
              {(servicesQuery.data?.data ?? []).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">Description</label>
            <textarea
              rows={2}
              value={ruleForm.description}
              onChange={(e) => setRuleForm({ ...ruleForm, description: e.target.value })}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
            <input
              type="checkbox"
              checked={ruleForm.isEnabled}
              onChange={(e) => setRuleForm({ ...ruleForm, isEnabled: e.target.checked })}
            />
            Rule enabled
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setRuleModalOpen(false)}
              className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saveRuleMutation.isPending}
              className="rounded-lg bg-navy-900 px-4 py-2 text-xs font-semibold text-white hover:bg-navy-800"
            >
              {saveRuleMutation.isPending ? 'Saving...' : 'Save Rule'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Create Incident from Alert Modal */}
      <Modal
        isOpen={Boolean(incidentModalAlert)}
        onClose={() => setIncidentModalAlert(null)}
        title="Create Incident from Alert"
        subtitle="Opens an incident linked directly to this alert for operator triage."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setIncidentError(null);
            if (incidentModalAlert) createIncidentMutation.mutate(incidentModalAlert);
          }}
          className="space-y-4"
        >
          {incidentError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
              {incidentError}
            </div>
          )}
          <div>
            <label className="block text-xs font-medium text-slate-700">Incident Title</label>
            <input
              type="text"
              required
              minLength={3}
              value={incidentTitle}
              onChange={(e) => setIncidentTitle(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Description</label>
            <textarea
              rows={4}
              required
              minLength={5}
              value={incidentDesc}
              onChange={(e) => setIncidentDesc(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setIncidentModalAlert(null)}
              className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={createIncidentMutation.isPending}
              className="rounded-lg bg-navy-900 px-4 py-2 text-xs font-semibold text-white hover:bg-navy-800"
            >
              {createIncidentMutation.isPending ? 'Creating...' : 'Create Incident'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        isOpen={Boolean(deleteRuleTarget)}
        onClose={() => setDeleteRuleTarget(null)}
        onConfirm={() => {
          if (deleteRuleTarget) deleteRuleMutation.mutate(deleteRuleTarget.id);
        }}
        title="Delete Alert Rule"
        message={`Delete alert rule "${deleteRuleTarget?.name}"? Existing alerts triggered by this rule will remain in history.`}
        confirmLabel="Delete Rule"
        isLoading={deleteRuleMutation.isPending}
      />
    </div>
  );
}
