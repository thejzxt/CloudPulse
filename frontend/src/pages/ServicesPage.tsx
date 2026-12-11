import { FormEvent, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Pause,
  Play,
  Plus,
  RefreshCw,
  Search,
  Server,
  ShieldCheck,
  Trash2,
  Pencil,
} from 'lucide-react';
import { ServiceStatusBadge } from '../components/ui/Badges';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { Modal } from '../components/ui/Modal';
import { Pagination } from '../components/ui/Pagination';
import { EmptyState, ErrorState, LoadingState } from '../components/ui/States';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { ApiError, apiRequest } from '../services/apiClient';
import { PaginationMeta, Service, ServiceCategory, ServiceStatus } from '../types/api';
import { formatRelativeTime } from '../utils/formatters';

interface ServicesListResponse {
  success: boolean;
  data: Service[];
  pagination: PaginationMeta;
}

interface ServiceFormState {
  name: string;
  description: string;
  category: ServiceCategory;
  endpoint: string;
  intervalSec: number;
  timeoutMs: number;
  expectedStatus: number;
  isEnabled: boolean;
}

const DEFAULT_FORM: ServiceFormState = {
  name: '',
  description: '',
  category: 'API',
  endpoint: 'https://',
  intervalSec: 30,
  timeoutMs: 5000,
  expectedStatus: 200,
  isEnabled: true,
};

export function ServicesPage() {
  const { isAdmin } = useAuth();
  const { addToast } = useToast();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  const [page, setPage] = useState(1);
  const [search, setSearch] = useState(searchParams.get('search') ?? '');
  const [categoryFilter, setCategoryFilter] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingService, setEditingService] = useState<Service | null>(null);
  const [form, setForm] = useState<ServiceFormState>(DEFAULT_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Service | null>(null);

  useEffect(() => {
    const paramSearch = searchParams.get('search') ?? '';
    setSearch(paramSearch);
    setPage(1);
  }, [searchParams]);

  const servicesQuery = useQuery({
    queryKey: ['services', { page, search, categoryFilter, statusFilter }],
    queryFn: () =>
      apiRequest<ServicesListResponse>('/services', {
        query: {
          page,
          limit: 15,
          search: search || undefined,
          category: categoryFilter || undefined,
          status: statusFilter || undefined,
        },
      }),
  });

  const saveMutation = useMutation({
    mutationFn: async (payload: ServiceFormState) => {
      if (editingService) {
        return apiRequest<{ success: boolean; data: Service }>(`/services/${editingService.id}`, {
          method: 'PUT',
          body: payload,
        });
      }
      return apiRequest<{ success: boolean; data: Service }>('/services', {
        method: 'POST',
        body: payload,
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['services'] });
      void queryClient.invalidateQueries({ queryKey: ['monitoring-overview'] });
      addToast({
        title: editingService ? 'Service updated' : 'Service registered',
        variant: 'success',
      });
      setModalOpen(false);
      setEditingService(null);
      setForm(DEFAULT_FORM);
      setFormError(null);
    },
    onError: (err) => {
      setFormError(err instanceof ApiError ? err.message : 'Unable to save service');
    },
  });

  const toggleMutation = useMutation({
    mutationFn: (svc: Service) =>
      apiRequest(`/services/${svc.id}`, {
        method: 'PUT',
        body: { isEnabled: !svc.isEnabled },
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['services'] });
      void queryClient.invalidateQueries({ queryKey: ['monitoring-overview'] });
      addToast({ title: 'Monitoring state updated', variant: 'success' });
    },
    onError: (err) => {
      addToast({
        title: 'Failed to update service',
        description: err instanceof ApiError ? err.message : undefined,
        variant: 'error',
      });
    },
  });

  const checkNowMutation = useMutation({
    mutationFn: (serviceId: string) =>
      apiRequest(`/services/${serviceId}/check`, { method: 'POST' }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['services'] });
      void queryClient.invalidateQueries({ queryKey: ['monitoring-overview'] });
      addToast({ title: 'Health check completed', variant: 'success' });
    },
    onError: (err) => {
      addToast({
        title: 'Health check failed',
        description: err instanceof ApiError ? err.message : undefined,
        variant: 'error',
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/services/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['services'] });
      void queryClient.invalidateQueries({ queryKey: ['monitoring-overview'] });
      addToast({ title: 'Service deleted', variant: 'success' });
      setDeleteTarget(null);
    },
    onError: (err) => {
      addToast({
        title: 'Delete failed',
        description: err instanceof ApiError ? err.message : undefined,
        variant: 'error',
      });
    },
  });

  const openCreateModal = () => {
    setEditingService(null);
    setForm(DEFAULT_FORM);
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (svc: Service) => {
    setEditingService(svc);
    setForm({
      name: svc.name,
      description: svc.description ?? '',
      category: svc.category,
      endpoint: svc.endpoint,
      intervalSec: svc.intervalSec,
      timeoutMs: svc.timeoutMs,
      expectedStatus: svc.expectedStatus,
      isEnabled: svc.isEnabled,
    });
    setFormError(null);
    setModalOpen(true);
  };

  const handleFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    saveMutation.mutate(form);
  };

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                const val = e.target.value;
                setSearch(val);
                setPage(1);
                if (val) setSearchParams({ search: val });
                else setSearchParams({});
              }}
              placeholder="Filter by name or URL..."
              className="w-56 rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-9 pr-3 text-sm focus:border-navy-800 focus:bg-white focus:outline-none"
            />
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => {
              setCategoryFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-700 focus:border-navy-800 focus:outline-none"
          >
            <option value="">All Categories</option>
            {(['API', 'WEB', 'DATABASE', 'CACHE', 'WORKER', 'OTHER'] as ServiceCategory[]).map(
              (cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ),
            )}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-700 focus:border-navy-800 focus:outline-none"
          >
            <option value="">All Statuses</option>
            {(['HEALTHY', 'DEGRADED', 'DOWN', 'UNKNOWN'] as ServiceStatus[]).map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
        </div>

        {isAdmin && (
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 rounded-lg bg-navy-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-navy-800"
          >
            <Plus className="h-4 w-4" />
            Register Service
          </button>
        )}
      </div>

      {/* Content */}
      {servicesQuery.isLoading ? (
        <LoadingState label="Loading registered services..." />
      ) : servicesQuery.isError || !servicesQuery.data ? (
        <ErrorState
          message={
            servicesQuery.error instanceof Error
              ? servicesQuery.error.message
              : 'Failed to load services'
          }
          onRetry={() => void servicesQuery.refetch()}
        />
      ) : servicesQuery.data.data.length === 0 ? (
        <EmptyState
          icon={<Server className="h-5 w-5" />}
          title="No services found"
          description="No monitored endpoints matched your filter. Register a public HTTP/HTTPS endpoint to start collecting availability and latency metrics."
          action={
            isAdmin ? (
              <button
                type="button"
                onClick={openCreateModal}
                className="rounded-lg bg-navy-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-navy-800"
              >
                Register Service
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <tr>
                  <th className="px-5 py-3">Service</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Interval / Timeout</th>
                  <th className="px-4 py-3">Latency</th>
                  <th className="px-4 py-3">24h Uptime</th>
                  <th className="px-4 py-3">Last Checked</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {servicesQuery.data.data.map((svc) => (
                  <tr key={svc.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3.5">
                      <Link
                        to={`/services/${svc.id}`}
                        className="font-semibold text-navy-900 hover:underline"
                      >
                        {svc.name}
                      </Link>
                      <p className="max-w-xs truncate text-xs text-slate-400">{svc.endpoint}</p>
                    </td>
                    <td className="px-4 py-3.5 text-xs font-medium text-slate-600">
                      {svc.category}
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-2">
                        <ServiceStatusBadge status={svc.currentStatus} />
                        {!svc.isEnabled && (
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500">
                            PAUSED
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-600">
                      {svc.intervalSec}s / {svc.timeoutMs}ms
                    </td>
                    <td className="px-4 py-3.5 font-mono text-xs text-slate-700">
                      {svc.lastResponseTimeMs !== null ? `${svc.lastResponseTimeMs} ms` : 'No data'}
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-700">
                      {svc.availability24hPercent !== null && svc.availability24hPercent !== undefined
                        ? `${svc.availability24hPercent}%`
                        : 'No data'}
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-500">
                      {formatRelativeTime(svc.lastCheckedAt)}
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => checkNowMutation.mutate(svc.id)}
                          disabled={checkNowMutation.isPending}
                          title="Run health check now"
                          className="rounded-md border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                        </button>
                        {isAdmin && (
                          <>
                            <button
                              type="button"
                              onClick={() => toggleMutation.mutate(svc)}
                              title={svc.isEnabled ? 'Pause monitoring' : 'Resume monitoring'}
                              className="rounded-md border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                            >
                              {svc.isEnabled ? (
                                <Pause className="h-3.5 w-3.5" />
                              ) : (
                                <Play className="h-3.5 w-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditModal(svc)}
                              title="Edit service"
                              className="rounded-md border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(svc)}
                              title="Delete service"
                              className="rounded-md border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination pagination={servicesQuery.data.pagination} onPageChange={setPage} />
        </div>
      )}

      {/* Create / Edit Modal */}
      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingService ? 'Edit Monitored Service' : 'Register Monitored Service'}
        subtitle="Health-check targets are validated against SSRF policies (HTTP/HTTPS public endpoints only)."
      >
        <form onSubmit={handleFormSubmit} className="space-y-4">
          {formError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
              {formError}
            </div>
          )}

          <div className="rounded-lg border border-sky-200 bg-sky-50/70 p-2.5 text-[11px] text-sky-800 flex items-start gap-2">
            <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5" />
            <span>
              SSRF Protection active: private networks, loopback, link-local, and cloud metadata IPs are blocked by default.
            </span>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-700">Service Name</label>
              <input
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Payments API"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-navy-800 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">Category</label>
              <select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value as ServiceCategory })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-navy-800 focus:outline-none"
              >
                {(['API', 'WEB', 'DATABASE', 'CACHE', 'WORKER', 'OTHER'] as ServiceCategory[]).map(
                  (c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ),
                )}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">Health-Check Endpoint</label>
            <input
              type="url"
              required
              value={form.endpoint}
              onChange={(e) => setForm({ ...form, endpoint: e.target.value })}
              placeholder="https://api.example.com/health"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-navy-800 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">Description</label>
            <textarea
              rows={2}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="Optional description of service ownership and SLA"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-navy-800 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700">Interval (s)</label>
              <input
                type="number"
                min={10}
                max={3600}
                required
                value={form.intervalSec}
                onChange={(e) => setForm({ ...form, intervalSec: Number(e.target.value) })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-navy-800 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Timeout (ms)</label>
              <input
                type="number"
                min={500}
                max={30000}
                required
                value={form.timeoutMs}
                onChange={(e) => setForm({ ...form, timeoutMs: Number(e.target.value) })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-navy-800 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Expected HTTP</label>
              <input
                type="number"
                min={100}
                max={599}
                required
                value={form.expectedStatus}
                onChange={(e) => setForm({ ...form, expectedStatus: Number(e.target.value) })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-navy-800 focus:outline-none"
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
            <input
              type="checkbox"
              checked={form.isEnabled}
              onChange={(e) => setForm({ ...form, isEnabled: e.target.checked })}
              className="rounded border-slate-300 text-navy-900"
            />
            Enable automated health checks immediately
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saveMutation.isPending}
              className="rounded-lg bg-navy-900 px-4 py-2 text-xs font-semibold text-white hover:bg-navy-800 disabled:opacity-50"
            >
              {saveMutation.isPending
                ? 'Saving...'
                : editingService
                  ? 'Save Changes'
                  : 'Register Service'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Delete Confirmation */}
      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) deleteMutation.mutate(deleteTarget.id);
        }}
        title="Delete Service"
        message={`Are you sure you want to remove "${deleteTarget?.name}"? All health-check history for this service will also be deleted.`}
        confirmLabel="Delete Service"
        isLoading={deleteMutation.isPending}
      />
    </div>
  );
}
