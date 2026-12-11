import { createContext, ReactNode, useContext, useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { io, Socket } from 'socket.io-client';
import { Alert, NotificationItem } from '../types/api';
import { useAuth } from './AuthContext';
import { useToast } from './ToastContext';

interface SocketContextValue {
  isConnected: boolean;
  lastEventAt: string | null;
}

const SocketContext = createContext<SocketContextValue>({
  isConnected: false,
  lastEventAt: null,
});

export function SocketProvider({ children }: { children: ReactNode }) {
  const { isAuthenticated, token } = useAuth();
  const queryClient = useQueryClient();
  const { addToast } = useToast();
  const [isConnected, setIsConnected] = useState(false);
  const [lastEventAt, setLastEventAt] = useState<string | null>(null);

  useEffect(() => {
    if (!isAuthenticated || !token) {
      setIsConnected(false);
      return;
    }

    const socketUrl = import.meta.env.VITE_SOCKET_URL || window.location.origin;
    const socket: Socket = io(socketUrl, {
      auth: { token },
      transports: ['websocket', 'polling'],
      reconnectionAttempts: 10,
      reconnectionDelay: 2000,
    });

    const markEvent = () => setLastEventAt(new Date().toISOString());

    socket.on('connect', () => {
      setIsConnected(true);
    });

    socket.on('disconnect', () => {
      setIsConnected(false);
    });

    socket.on('service:status_changed', (payload: { serviceName?: string; currentStatus?: string }) => {
      markEvent();
      void queryClient.invalidateQueries({ queryKey: ['monitoring-overview'] });
      void queryClient.invalidateQueries({ queryKey: ['services'] });
      void queryClient.invalidateQueries({ queryKey: ['service-detail'] });
      if (payload?.serviceName) {
        addToast({
          title: `Service status changed: ${payload.serviceName}`,
          description: `Current status is now ${payload.currentStatus}`,
          variant: payload.currentStatus === 'DOWN' ? 'error' : payload.currentStatus === 'HEALTHY' ? 'success' : 'warning',
        });
      }
    });

    socket.on('monitoring:health_check', () => {
      markEvent();
      void queryClient.invalidateQueries({ queryKey: ['monitoring-overview'] });
      void queryClient.invalidateQueries({ queryKey: ['services'] });
      void queryClient.invalidateQueries({ queryKey: ['service-detail'] });
    });

    socket.on('service:created', () => {
      markEvent();
      void queryClient.invalidateQueries({ queryKey: ['services'] });
      void queryClient.invalidateQueries({ queryKey: ['monitoring-overview'] });
    });

    socket.on('service:updated', () => {
      markEvent();
      void queryClient.invalidateQueries({ queryKey: ['services'] });
      void queryClient.invalidateQueries({ queryKey: ['service-detail'] });
      void queryClient.invalidateQueries({ queryKey: ['monitoring-overview'] });
    });

    socket.on('service:deleted', () => {
      markEvent();
      void queryClient.invalidateQueries({ queryKey: ['services'] });
      void queryClient.invalidateQueries({ queryKey: ['monitoring-overview'] });
    });

    socket.on('monitoring:metrics', () => {
      markEvent();
      void queryClient.invalidateQueries({ queryKey: ['monitoring-metrics'] });
      void queryClient.invalidateQueries({ queryKey: ['monitoring-overview'] });
    });

    socket.on('alert:created', (alert: Alert) => {
      markEvent();
      void queryClient.invalidateQueries({ queryKey: ['alerts'] });
      void queryClient.invalidateQueries({ queryKey: ['monitoring-overview'] });
      addToast({
        title: `New ${alert.severity} Alert`,
        description: alert.title,
        variant: alert.severity === 'CRITICAL' ? 'error' : alert.severity === 'WARNING' ? 'warning' : 'info',
      });
    });

    socket.on('alert:updated', () => {
      markEvent();
      void queryClient.invalidateQueries({ queryKey: ['alerts'] });
      void queryClient.invalidateQueries({ queryKey: ['monitoring-overview'] });
    });

    socket.on('incident:created', () => {
      markEvent();
      void queryClient.invalidateQueries({ queryKey: ['incidents'] });
      void queryClient.invalidateQueries({ queryKey: ['monitoring-overview'] });
    });

    socket.on('incident:updated', () => {
      markEvent();
      void queryClient.invalidateQueries({ queryKey: ['incidents'] });
      void queryClient.invalidateQueries({ queryKey: ['incident-detail'] });
      void queryClient.invalidateQueries({ queryKey: ['monitoring-overview'] });
    });

    socket.on('notification:new', (notification: NotificationItem) => {
      markEvent();
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
      if (notification.type === 'INCIDENT_ASSIGNED') {
        addToast({
          title: notification.title,
          description: notification.message,
          variant: 'info',
        });
      }
    });

    return () => {
      socket.disconnect();
      setIsConnected(false);
    };
  }, [isAuthenticated, token, queryClient, addToast]);

  return (
    <SocketContext.Provider value={{ isConnected, lastEventAt }}>
      {children}
    </SocketContext.Provider>
  );
}

export function useSocket() {
  return useContext(SocketContext);
}
