import { FormEvent, useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  AlertTriangle,
  Bell,
  ChevronRight,
  Cpu,
  FileText,
  Flame,
  LayoutDashboard,
  LogOut,
  Menu,
  Search,
  Server,
  Settings,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import { apiRequest } from '../services/apiClient';
import { NotificationItem } from '../types/api';

interface NotificationsSummaryResponse {
  success: boolean;
  data: NotificationItem[];
  unreadCount: number;
}

const ROUTE_TITLES: Array<{ prefix: string; title: string; breadcrumb: string }> = [
  { prefix: '/services/', title: 'Service Details', breadcrumb: 'Services / Detail' },
  { prefix: '/services', title: 'Services', breadcrumb: 'Services' },
  { prefix: '/infrastructure', title: 'Infrastructure Metrics', breadcrumb: 'Infrastructure' },
  { prefix: '/alerts', title: 'Alert Management', breadcrumb: 'Alerts' },
  { prefix: '/incidents/', title: 'Incident Details', breadcrumb: 'Incidents / Detail' },
  { prefix: '/incidents', title: 'Incident Management', breadcrumb: 'Incidents' },
  { prefix: '/notifications', title: 'Notifications', breadcrumb: 'Notifications' },
  { prefix: '/audit-logs', title: 'Audit Logs', breadcrumb: 'Audit Logs' },
  { prefix: '/users', title: 'User Management', breadcrumb: 'User Management' },
  { prefix: '/settings', title: 'Platform Settings', breadcrumb: 'Settings' },
  { prefix: '/', title: 'Monitoring Overview', breadcrumb: 'Overview' },
];

export function DashboardLayout() {
  const { user, isAdmin, logout } = useAuth();
  const { isConnected } = useSocket();
  const location = useLocation();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const profileMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!profileMenuOpen) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (profileMenuRef.current && !profileMenuRef.current.contains(event.target as Node)) {
        setProfileMenuOpen(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setProfileMenuOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleEscape);
    };
  }, [profileMenuOpen]);

  const { data: notificationsData } = useQuery({
    queryKey: ['notifications', 'header'],
    queryFn: () =>
      apiRequest<NotificationsSummaryResponse>('/notifications', {
        query: { limit: 5 },
      }),
    refetchInterval: 60_000,
  });

  const unreadCount = notificationsData?.unreadCount ?? 0;

  const currentMeta =
    ROUTE_TITLES.find((r) =>
      r.prefix === '/' ? location.pathname === '/' : location.pathname.startsWith(r.prefix),
    ) ?? ROUTE_TITLES[ROUTE_TITLES.length - 1]!;

  const navItems = [
    { to: '/', label: 'Overview', icon: LayoutDashboard, exact: true },
    { to: '/services', label: 'Services', icon: Server },
    { to: '/infrastructure', label: 'Infrastructure', icon: Cpu },
    { to: '/alerts', label: 'Alerts', icon: AlertTriangle },
    { to: '/incidents', label: 'Incidents', icon: Flame },
    { to: '/notifications', label: 'Notifications', icon: Bell, badge: unreadCount },
    { to: '/audit-logs', label: 'Audit Logs', icon: FileText },
    ...(isAdmin ? [{ to: '/users', label: 'User Management', icon: Users }] : []),
    { to: '/settings', label: 'Settings', icon: Settings },
  ];

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = searchTerm.trim();
    if (!trimmed) return;
    navigate(`/services?search=${encodeURIComponent(trimmed)}`);
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      {/* Mobile Backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-900/60 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Dark Navy Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-64 flex-col bg-navy-900 text-slate-200 transition-transform duration-200 lg:static lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-16 items-center justify-between border-b border-slate-800 px-5">
          <Link to="/" className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-500/15 text-sky-400">
              <Activity className="h-5 w-5" />
            </div>
            <div>
              <span className="text-sm font-bold tracking-wide text-white">CLOUDPULSE</span>
              <p className="text-[10px] font-medium uppercase tracking-wider text-slate-400">
                Observability
              </p>
            </div>
          </Link>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white lg:hidden"
            aria-label="Close sidebar"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.exact}
                onClick={() => setSidebarOpen(false)}
                className={({ isActive }) =>
                  `flex items-center justify-between rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-slate-800 text-white'
                      : 'text-slate-300 hover:bg-slate-800/60 hover:text-white'
                  }`
                }
              >
                <span className="flex items-center gap-3">
                  <Icon className="h-4 w-4 shrink-0 text-slate-400" />
                  {item.label}
                </span>
                {item.badge !== undefined && item.badge > 0 && (
                  <span className="rounded-full bg-rose-600 px-2 py-0.5 text-[11px] font-semibold text-white">
                    {item.badge > 99 ? '99+' : item.badge}
                  </span>
                )}
              </NavLink>
            );
          })}
        </nav>

        <div className="border-t border-slate-800 px-4 py-3 text-xs text-slate-400">
          <div className="flex items-center justify-between">
            <span>Realtime Stream</span>
            <span className="inline-flex items-center gap-1.5 font-medium text-slate-200">
              <span
                className={`h-2 w-2 rounded-full ${isConnected ? 'bg-emerald-400' : 'bg-amber-400'}`}
              />
              {isConnected ? 'Connected' : 'Reconnecting'}
            </span>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar */}
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 lg:hidden"
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div>
              <div className="hidden items-center gap-1 text-[11px] font-medium text-slate-400 sm:flex">
                <span>CloudPulse</span>
                <ChevronRight className="h-3 w-3" />
                <span className="text-slate-600">{currentMeta.breadcrumb}</span>
              </div>
              <h1 className="text-base font-semibold text-slate-900 sm:text-lg">
                {currentMeta.title}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <form onSubmit={handleSearchSubmit} className="relative hidden md:block">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search services..."
                className="w-56 rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-9 pr-3 text-sm text-slate-800 placeholder:text-slate-400 focus:border-navy-700 focus:bg-white focus:outline-none"
              />
            </form>

            <Link
              to="/notifications"
              className="relative rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 hover:text-slate-900"
              aria-label="Notifications"
            >
              <Bell className="h-4 w-4" />
              {unreadCount > 0 && (
                <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white">
                  {unreadCount > 99 ? '99+' : unreadCount}
                </span>
              )}
            </Link>

            <div className="relative" ref={profileMenuRef}>
              <button
                type="button"
                onClick={() => setProfileMenuOpen((v) => !v)}
                className="flex items-center gap-2.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-left hover:bg-slate-50"
              >
                <div className="flex h-7 w-7 items-center justify-center rounded-full bg-navy-900 text-xs font-semibold text-white">
                  {user?.name?.charAt(0).toUpperCase() ?? 'U'}
                </div>
                <div className="hidden sm:block">
                  <p className="text-xs font-semibold text-slate-900 leading-tight">{user?.name}</p>
                  <p className="text-[11px] font-medium text-slate-500 leading-tight">
                    {user?.role}
                  </p>
                </div>
              </button>

              {profileMenuOpen && (
                <div className="absolute right-0 mt-2 w-56 rounded-xl border border-slate-200 bg-white py-2 shadow-lg">
                  <div className="border-b border-slate-100 px-4 py-2">
                    <p className="text-xs font-semibold text-slate-900">{user?.name}</p>
                    <p className="truncate text-xs text-slate-500">{user?.email}</p>
                    <span className="mt-1 inline-block rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
                      {user?.role}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleLogout()}
                    className="flex w-full items-center gap-2 px-4 py-2 text-left text-xs font-medium text-rose-600 hover:bg-rose-50"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    Sign out
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Page Workspace */}
        <main className="flex-1 p-4 sm:p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
