import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { FileText, Search } from 'lucide-react';
import { Pagination } from '../components/ui/Pagination';
import { EmptyState, ErrorState, LoadingState } from '../components/ui/States';
import { apiRequest } from '../services/apiClient';
import { AuditLogItem, PaginationMeta } from '../types/api';
import { formatDateTime } from '../utils/formatters';

interface AuditLogsResponse {
  success: boolean;
  data: AuditLogItem[];
  pagination: PaginationMeta;
}

export function AuditLogsPage() {
  const [page, setPage] = useState(1);
  const [entityType, setEntityType] = useState('');
  const [search, setSearch] = useState('');

  const query = useQuery({
    queryKey: ['audit-logs', { page, entityType, search }],
    queryFn: () =>
      apiRequest<AuditLogsResponse>('/audit-logs', {
        query: {
          page,
          limit: 25,
          entityType: entityType || undefined,
          search: search || undefined,
        },
      }),
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search action or actor email..."
            className="w-64 rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-9 pr-3 text-sm"
          />
        </div>

        <select
          value={entityType}
          onChange={(e) => {
            setEntityType(e.target.value);
            setPage(1);
          }}
          className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-700"
        >
          <option value="">All Entity Types</option>
          {['USER', 'SERVICE', 'ALERT', 'ALERT_RULE', 'INCIDENT', 'SETTING'].map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      </div>

      {query.isLoading ? (
        <LoadingState label="Loading audit logs..." />
      ) : query.isError || !query.data ? (
        <ErrorState
          message={query.error instanceof Error ? query.error.message : 'Failed to load audit logs'}
          onRetry={() => void query.refetch()}
        />
      ) : query.data.data.length === 0 ? (
        <EmptyState
          icon={<FileText className="h-5 w-5" />}
          title="No audit logs matched"
          description="Authentication, service modifications, alert state transitions, and incident changes appear here."
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 font-medium text-slate-500">
                <tr>
                  <th className="px-5 py-3">Timestamp</th>
                  <th className="px-4 py-3">Actor</th>
                  <th className="px-4 py-3">Action</th>
                  <th className="px-4 py-3">Entity</th>
                  <th className="px-4 py-3">Details</th>
                  <th className="px-4 py-3">IP</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {query.data.data.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/70">
                    <td className="whitespace-nowrap px-5 py-3 text-slate-600">
                      {formatDateTime(log.createdAt)}
                    </td>
                    <td className="px-4 py-3 text-slate-800">
                      {log.actor?.name ?? log.actorEmail ?? 'System'}
                    </td>
                    <td className="px-4 py-3 font-mono font-semibold text-navy-900">
                      {log.action}
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {log.entityType}
                      {log.entityId ? ` (${log.entityId.slice(0, 8)}...)` : ''}
                    </td>
                    <td className="max-w-xs truncate px-4 py-3 font-mono text-slate-500">
                      {log.details ? JSON.stringify(log.details) : '—'}
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-500">
                      {log.ipAddress ?? '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination pagination={query.data.pagination} onPageChange={setPage} />
        </div>
      )}
    </div>
  );
}
