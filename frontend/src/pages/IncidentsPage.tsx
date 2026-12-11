import { FormEvent, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Flame, Plus, Search } from 'lucide-react';
import { IncidentStatusBadge, SeverityBadge } from '../components/ui/Badges';
import { Modal } from '../components/ui/Modal';
import { Pagination } from '../components/ui/Pagination';
import { EmptyState, ErrorState, LoadingState } from '../components/ui/States';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { ApiError, apiRequest } from '../services/apiClient';
import {
  Incident,
  IncidentStatus,
  PaginationMeta,
  Service,
  Severity,
  User,
} from '../types/api';
import { formatRelativeTime } from '../utils/formatters';

interface IncidentsResponse {
  success: boolean;
  data: Incident[];
  pagination: PaginationMeta;
}

export function IncidentsPage() {
  const { isAdmin } = useAuth();
  const { addToast } = useToast();
  const queryClient = useQueryClient();

  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState('');
  const [severityFilter, setSeverityFilter] = useState('');
  const [search, setSearch] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [severity, setSeverity] = useState<Severity>('WARNING');
  const [serviceId, setServiceId] = useState('');
  const [assignedToId, setAssignedToId] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const incidentsQuery = useQuery({
    queryKey: ['incidents', { page, statusFilter, severityFilter, search }],
    queryFn: () =>
      apiRequest<IncidentsResponse>('/incidents', {
        query: {
          page,
          limit: 20,
          status: statusFilter || undefined,
          severity: severityFilter || undefined,
          search: search || undefined,
        },
      }),
  });

  const servicesQuery = useQuery({
    queryKey: ['services', 'all-for-select'],
    queryFn: () =>
      apiRequest<{ success: boolean; data: Service[] }>('/services', { query: { limit: 100 } }),
  });

  const usersQuery = useQuery({
    queryKey: ['users', 'active-assignees'],
    queryFn: () =>
      apiRequest<{ success: boolean; data: User[] }>('/users', {
        query: { isActive: 'true', limit: 100 },
      }),
    enabled: isAdmin,
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiRequest('/incidents', {
        method: 'POST',
        body: {
          title,
          description,
          severity,
          serviceId: serviceId || null,
          ...(isAdmin && assignedToId ? { assignedToId } : {}),
        },
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['incidents'] });
      void queryClient.invalidateQueries({ queryKey: ['monitoring-overview'] });
      addToast({ title: 'Incident created', variant: 'success' });
      setModalOpen(false);
      setTitle('');
      setDescription('');
      setSeverity('WARNING');
      setServiceId('');
      setAssignedToId('');
      setFormError(null);
    },
    onError: (err) => {
      setFormError(err instanceof ApiError ? err.message : 'Unable to create incident');
    },
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    createMutation.mutate();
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
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search incidents..."
              className="w-56 rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-9 pr-3 text-sm"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-700"
          >
            <option value="">All Statuses</option>
            {(['OPEN', 'INVESTIGATING', 'RESOLVED', 'CLOSED'] as IncidentStatus[]).map((st) => (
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
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-700"
          >
            <option value="">All Severities</option>
            {(['CRITICAL', 'WARNING', 'INFO'] as Severity[]).map((sev) => (
              <option key={sev} value={sev}>
                {sev}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={() => setModalOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-navy-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-navy-800"
        >
          <Plus className="h-4 w-4" />
          New Incident
        </button>
      </div>

      {/* Table */}
      {incidentsQuery.isLoading ? (
        <LoadingState label="Loading incidents..." />
      ) : incidentsQuery.isError || !incidentsQuery.data ? (
        <ErrorState
          message={
            incidentsQuery.error instanceof Error
              ? incidentsQuery.error.message
              : 'Failed to load incidents.'
          }
          onRetry={() => void incidentsQuery.refetch()}
        />
      ) : incidentsQuery.data.data.length === 0 ? (
        <EmptyState
          icon={<Flame className="h-5 w-5" />}
          title="No incidents found"
          description="Create an incident manually or escalate an active alert to begin incident tracking."
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <tr>
                  <th className="px-5 py-3">Incident</th>
                  <th className="px-4 py-3">Severity</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Service</th>
                  <th className="px-4 py-3">Assigned Operator</th>
                  <th className="px-4 py-3">Updated</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {incidentsQuery.data.data.map((inc) => (
                  <tr key={inc.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3.5">
                      <Link
                        to={`/incidents/${inc.id}`}
                        className="font-semibold text-navy-900 hover:underline"
                      >
                        {inc.title}
                      </Link>
                      <p className="mt-0.5 max-w-md truncate text-xs text-slate-500">
                        {inc.description}
                      </p>
                    </td>
                    <td className="px-4 py-3.5">
                      <SeverityBadge severity={inc.severity} />
                    </td>
                    <td className="px-4 py-3.5">
                      <IncidentStatusBadge status={inc.status} />
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-600">
                      {inc.service?.name ?? 'General / Infra'}
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-700">
                      {inc.assignedTo ? inc.assignedTo.name : 'Unassigned'}
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-500">
                      {formatRelativeTime(inc.updatedAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination pagination={incidentsQuery.data.pagination} onPageChange={setPage} />
        </div>
      )}

      {/* Create Incident Modal */}
      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Create Incident"
        subtitle="Track investigation, assignment, and resolution notes."
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          {formError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
              {formError}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700">Title</label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Elevated 5xx errors on Checkout API"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-700">Severity</label>
              <select
                value={severity}
                onChange={(e) => setSeverity(e.target.value as Severity)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="CRITICAL">CRITICAL</option>
                <option value="WARNING">WARNING</option>
                <option value="INFO">INFO</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Affected Service</label>
              <select
                value={serviceId}
                onChange={(e) => setServiceId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">None / Platform-wide</option>
                {(servicesQuery.data?.data ?? []).map((svc) => (
                  <option key={svc.id} value={svc.id}>
                    {svc.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {isAdmin && (
            <div>
              <label className="block text-xs font-medium text-slate-700">Assign Operator</label>
              <select
                value={assignedToId}
                onChange={(e) => setAssignedToId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">Unassigned</option>
                {(usersQuery.data?.data ?? []).map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} ({u.role})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700">Description</label>
            <textarea
              rows={4}
              required
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe impact, symptoms, and initial observations..."
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={createMutation.isPending}
              className="rounded-lg bg-navy-900 px-4 py-2 text-xs font-semibold text-white hover:bg-navy-800"
            >
              {createMutation.isPending ? 'Creating...' : 'Create Incident'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
