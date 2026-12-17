'use client';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import { useToast } from '@/components/Toast';

/**
 * Tempo real: o servidor envia apenas identificadores; a tela recarrega os dados pela API REST,
 * que aplica as permissões. Reconexão automática; ao reconectar, tudo é recarregado.
 */
export function useRealtime(meId: string, onRevoked: () => void) {
  const qc = useQueryClient();
  const toast = useToast();
  const [connected, setConnected] = useState(true);
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  useEffect(() => {
    const url = process.env.NEXT_PUBLIC_SOCKET_URL || undefined;
    const socket: Socket = io(url ?? '', { path: '/socket.io', transports: ['websocket'], withCredentials: true, reconnectionDelayMax: 10_000 });

    const later = (key: string, fn: () => void, ms = 250) => {
      clearTimeout(timers.current[key]);
      timers.current[key] = setTimeout(fn, ms);
    };
    const lists = () =>
      later('lists', () => {
        qc.invalidateQueries({ queryKey: ['tickets'] });
        qc.invalidateQueries({ queryKey: ['counters'] });
      });
    const ticket = (id?: string) => {
      lists();
      if (id) later(`t:${id}`, () => {
        qc.invalidateQueries({ queryKey: ['ticket', id] });
        qc.invalidateQueries({ queryKey: ['timeline', id] });
      }, 120);
    };

    socket.on('connect', () => {
      setConnected(true);
      qc.invalidateQueries();
    });
    socket.on('disconnect', () => setConnected(false));
    socket.on('connect_error', () => setConnected(false));
    for (const ev of ['ticket.created', 'ticket.updated', 'ticket.assigned', 'ticket.transferred', 'ticket.read', 'message.created', 'message.status', 'message.updated', 'note.created', 'sla.warning', 'sla.breached']) {
      socket.on(ev, (p: { ticketId?: string }) => ticket(p?.ticketId));
    }
    socket.on('presence.changed', () => later('presence', () => { qc.invalidateQueries({ queryKey: ['departments'] }); qc.invalidateQueries({ queryKey: ['users'] }); }, 500));
    socket.on('notification.created', (n: { title?: string }) => {
      qc.invalidateQueries({ queryKey: ['notifications'] });
      if (n?.title) toast(n.title, 'info');
      if (typeof document !== 'undefined' && document.hidden && 'Notification' in window && Notification.permission === 'granted' && n?.title) {
        try { new Notification('Forvant Atendimento', { body: n.title, icon: '/forvant-ui/img/favicon.png' }); } catch {}
      }
    });
    socket.on('session.revoked', onRevoked);
    socket.on('session.invalid', onRevoked);
    return () => {
      Object.values(timers.current).forEach(clearTimeout);
      socket.removeAllListeners();
      socket.disconnect();
    };
  }, [qc, meId, onRevoked, toast]);

  return connected;
}
