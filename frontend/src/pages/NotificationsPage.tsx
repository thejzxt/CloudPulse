import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCheck } from 'lucide-react';
import { SeverityBadge } from '../components/ui/Badges';
import { Pagination } from '../components/ui/Pagination';
import { EmptyState, ErrorState, LoadingState } from '../components/ui/States';
import { useToast } from '../context/ToastContext';
import { apiRequest } from '../services/apiClient';
import { NotificationItem, NotificationType, PaginationMeta } from '../types/api';
import { formatDateTime } from '../utils/formatters';

interface NotificationsResponse {
  success: boolean;
  data: NotificationItem[];
  unreadCount: number;
  pagination: PaginationMeta;
}

function getEntityLink(item: NotificationItem): string | null {
  if (!item.relatedEntityType || !item.relatedEntityId) return null;
  if (item.relatedEntityType === 'SERVICE') return `/services/${item.relatedEntityId}`;
  if (item.relatedEntityType === 'INCIDENT') return `/incidents/${item.relatedEntityId}`;
  if (item.relatedEntityType === 'ALERT') return '/alerts';
  return null;
}

export function NotificationsPage() {
  const { addToast } = useToast();
  const queryClient = useQueryClient();

  const [page, setPage] = useState(1);
  const [readFilter, setReadFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');

  const query = useQuery({
    queryKey: ['notifications', { page, readFilter, typeFilter }],
    queryFn: () =>
      apiRequest<NotificationsResponse>('/notifications', {
        query: {
          page,
          limit: 20,
          isRead: readFilter || undefined,
          type: typeFilter || undefined,
        },
      }),
  });

  const markReadMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/notifications/${id}/read`, { method: 'PATCH' }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });

  const markAllMutation = useMutation({
    mutationFn: () => apiRequest('/notifications/read-all', { method: 'PATCH' }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
      addToast({ title: 'All notifications marked as read', variant: 'success' });
    },
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center gap-3">
          <select
            value={readFilter}
            onChange={(e) => {
              setReadFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-700"
          >
            <option value="">All Notifications</option>
            <option value="false">Unread Only</option>
            <option value="true">Read Only</option>
          </select>

          <select
            value={typeFilter}
            onChange={(e) => {
              setTypeFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-700"
          >
            <option value="">All Types</option>
            {(
              [
                'ALERT_TRIGGERED',
                'SERVICE_OUTAGE',
                'SERVICE_RECOVERED',
                'INCIDENT_ASSIGNED',
                'INCIDENT_RESOLVED',
                'SYSTEM',
              ] as NotificationType[]
            ).map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={() => markAllMutation.mutate()}
          disabled={markAllMutation.isPending || (query.data?.unreadCount ?? 0) === 0}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
        >
          <CheckCheck className="h-4 w-4" />
          Mark All Read
        </button>
      </div>

      {query.isLoading ? (
        <LoadingState label="Loading notifications..." />
      ) : query.isError || !query.data ? (
        <ErrorState
          message={query.error instanceof Error ? query.error.message : 'Failed to load notifications'}
          onRetry={() => void query.refetch()}
        />
      ) : query.data.data.length === 0 ? (
        <EmptyState
          icon={<Bell className="h-5 w-5" />}
          title="No notifications"
          description="Notifications are generated automatically for service outages, alerts, and incident updates."
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <ul className="divide-y divide-slate-100">
            {query.data.data.map((item) => {
              const link = getEntityLink(item);
              return (
                <li
                  key={item.id}
                  className={`flex flex-wrap items-start justify-between gap-4 p-4 ${
                    item.isRead ? 'bg-white' : 'bg-sky-50/40'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <SeverityBadge severity={item.severity} />
                      <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                        {item.type}
                      </span>
                      {!item.isRead && (
                        <span className="h-2 w-2 rounded-full bg-sky-600" title="Unread" />
                      )}
                      <span className="text-xs text-slate-400">
                        {formatDateTime(item.createdAt)}
                      </span>
                    </div>
                    <p className="mt-1.5 text-sm font-semibold text-slate-900">{item.title}</p>
                    <p className="mt-0.5 text-xs text-slate-600">{item.message}</p>
                  </div>

                  <div className="flex items-center gap-2">
                    {link && (
                      <Link
                        to={link}
                        className="rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-navy-900 hover:bg-slate-50"
                      >
                        Inspect
                      </Link>
                    )}
                    {!item.isRead && (
                      <button
                        type="button"
                        onClick={() => markReadMutation.mutate(item.id)}
                        className="rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                      >
                        Mark read
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
          <Pagination pagination={query.data.pagination} onPageChange={setPage} />
        </div>
      )}
    </div>
  );
}
