import { FormEvent, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, MessageSquarePlus, Save } from 'lucide-react';
import { IncidentStatusBadge, SeverityBadge } from '../components/ui/Badges';
import { ErrorState, LoadingState } from '../components/ui/States';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { ApiError, apiRequest } from '../services/apiClient';
import { Incident, IncidentStatus, User } from '../types/api';
import { formatDateTime } from '../utils/formatters';

const ALLOWED_NEXT_STATUSES: Record<IncidentStatus, IncidentStatus[]> = {
  OPEN: ['OPEN', 'INVESTIGATING', 'RESOLVED', 'CLOSED'],
  INVESTIGATING: ['INVESTIGATING', 'RESOLVED', 'CLOSED'],
  RESOLVED: ['RESOLVED', 'INVESTIGATING', 'CLOSED'],
  CLOSED: ['CLOSED'],
};

export function IncidentDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { isAdmin } = useAuth();
  const { addToast } = useToast();
  const queryClient = useQueryClient();

  const [status, setStatus] = useState<IncidentStatus>('OPEN');
  const [assignedToId, setAssignedToId] = useState('');
  const [resolutionNotes, setResolutionNotes] = useState('');
  const [noteContent, setNoteContent] = useState('');

  const incidentQuery = useQuery({
    queryKey: ['incident-detail', id],
    queryFn: () => apiRequest<{ success: boolean; data: Incident }>(`/incidents/${id}`),
    enabled: Boolean(id),
  });

  const usersQuery = useQuery({
    queryKey: ['users', 'active-assignees'],
    queryFn: () =>
      apiRequest<{ success: boolean; data: User[] }>('/users', {
        query: { isActive: 'true', limit: 100 },
      }),
    enabled: isAdmin,
  });

  useEffect(() => {
    if (incidentQuery.data?.data) {
      const inc = incidentQuery.data.data;
      setStatus(inc.status);
      setAssignedToId(inc.assignedToId ?? '');
      setResolutionNotes(inc.resolutionNotes ?? '');
    }
  }, [incidentQuery.data]);

  const updateMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/incidents/${id}`, {
        method: 'PATCH',
        body: {
          status,
          resolutionNotes: resolutionNotes || null,
          ...(isAdmin ? { assignedToId: assignedToId || null } : {}),
        },
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['incident-detail', id] });
      void queryClient.invalidateQueries({ queryKey: ['incidents'] });
      void queryClient.invalidateQueries({ queryKey: ['monitoring-overview'] });
      addToast({ title: 'Incident updated', variant: 'success' });
    },
    onError: (err) => {
      addToast({
        title: 'Update failed',
        description: err instanceof ApiError ? err.message : undefined,
        variant: 'error',
      });
    },
  });

  const noteMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/incidents/${id}/notes`, {
        method: 'POST',
        body: { content: noteContent },
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['incident-detail', id] });
      setNoteContent('');
      addToast({ title: 'Note added', variant: 'success' });
    },
    onError: (err) => {
      addToast({
        title: 'Failed to add note',
        description: err instanceof ApiError ? err.message : undefined,
        variant: 'error',
      });
    },
  });

  if (incidentQuery.isLoading) {
    return <LoadingState label="Loading incident details..." />;
  }

  if (incidentQuery.isError || !incidentQuery.data) {
    return (
      <ErrorState
        message={
          incidentQuery.error instanceof Error
            ? incidentQuery.error.message
            : 'Unable to load incident.'
        }
        onRetry={() => void incidentQuery.refetch()}
      />
    );
  }

  const incident = incidentQuery.data.data;

  return (
    <div className="space-y-6">
      <Link
        to="/incidents"
        className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to Incidents
      </Link>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Main Incident Description & Notes */}
        <div className="space-y-6 lg:col-span-2">
          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <div className="flex flex-wrap items-center gap-2">
              <SeverityBadge severity={incident.severity} />
              <IncidentStatusBadge status={incident.status} />
              {incident.service && (
                <Link
                  to={`/services/${incident.service.id}`}
                  className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-navy-900 hover:underline"
                >
                  {incident.service.name}
                </Link>
              )}
            </div>

            <h2 className="mt-3 text-lg font-bold text-slate-900">{incident.title}</h2>
            <p className="mt-2 whitespace-pre-wrap text-sm text-slate-700">
              {incident.description}
            </p>

            <div className="mt-4 grid grid-cols-2 gap-4 border-t border-slate-100 pt-4 text-xs text-slate-500 sm:grid-cols-3">
              <div>
                <span>Created by</span>
                <p className="font-medium text-slate-800">{incident.createdBy?.name ?? 'System'}</p>
              </div>
              <div>
                <span>Created at</span>
                <p className="font-medium text-slate-800">{formatDateTime(incident.createdAt)}</p>
              </div>
              <div>
                <span>Resolved at</span>
                <p className="font-medium text-slate-800">
                  {incident.resolvedAt ? formatDateTime(incident.resolvedAt) : 'Not resolved'}
                </p>
              </div>
            </div>
          </div>

          {/* Activity Timeline / Notes */}
          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <h3 className="text-sm font-semibold text-slate-900">Incident Activity &amp; Notes</h3>
            <div className="mt-4 space-y-3">
              {!incident.notes || incident.notes.length === 0 ? (
                <p className="text-xs text-slate-500">No investigation notes added yet.</p>
              ) : (
                incident.notes.map((note) => (
                  <div
                    key={note.id}
                    className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 text-xs"
                  >
                    <div className="flex items-center justify-between text-slate-500">
                      <span className="font-semibold text-slate-900">{note.author.name}</span>
                      <span>{formatDateTime(note.createdAt)}</span>
                    </div>
                    <p className="mt-1.5 whitespace-pre-wrap text-slate-700">{note.content}</p>
                  </div>
                ))
              )}
            </div>

            <form
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                if (noteContent.trim()) noteMutation.mutate();
              }}
              className="mt-5 space-y-2 border-t border-slate-100 pt-4"
            >
              <label className="block text-xs font-medium text-slate-700">
                Add Investigation Note
              </label>
              <textarea
                rows={3}
                required
                value={noteContent}
                onChange={(e) => setNoteContent(e.target.value)}
                placeholder="Document root cause findings, mitigation steps, or handoff notes..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-navy-800 focus:outline-none"
              />
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={noteMutation.isPending}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-navy-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-navy-800 disabled:opacity-50"
                >
                  <MessageSquarePlus className="h-3.5 w-3.5" />
                  {noteMutation.isPending ? 'Posting...' : 'Add Note'}
                </button>
              </div>
            </form>
          </div>
        </div>

        {/* Right Side Controls */}
        <div className="space-y-4">
          <form
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              updateMutation.mutate();
            }}
            className="rounded-xl border border-slate-200 bg-white p-5 space-y-4"
          >
            <h3 className="text-sm font-semibold text-slate-900">Incident Workflow</h3>

            <div>
              <label className="block text-xs font-medium text-slate-700">Status</label>
              <select
                value={status}
                disabled={incident.status === 'CLOSED'}
                onChange={(e) => setStatus(e.target.value as IncidentStatus)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-100"
              >
                {ALLOWED_NEXT_STATUSES[incident.status].map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">Assigned Operator</label>
              {isAdmin ? (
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
              ) : (
                <p className="mt-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700">
                  {incident.assignedTo?.name ?? 'Unassigned'}
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">Resolution Notes</label>
              <textarea
                rows={4}
                value={resolutionNotes}
                onChange={(e) => setResolutionNotes(e.target.value)}
                placeholder="Summary of root cause and final resolution..."
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <button
              type="submit"
              disabled={updateMutation.isPending}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-navy-900 px-4 py-2 text-xs font-semibold text-white hover:bg-navy-800 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              {updateMutation.isPending ? 'Saving...' : 'Update Incident'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
