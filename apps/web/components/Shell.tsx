'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { get, post, put } from '@/lib/api';
import { fmtRelative, USER_STATUS_LABELS } from '@/lib/format';
import { useRealtime } from '@/lib/realtime';
import { useCan, useMe } from '@/lib/session';
import type { Notification } from '@/lib/types';
import { Icon } from './Icon';
import { useTheme } from './Theme';
import { Avatar } from './ui';

export function Shell({ children, onRevoked }: { children: React.ReactNode; onRevoked: () => void }) {
  const me = useMe();
  const can = useCan();
  const pathname = usePathname();
  const router = useRouter();
  const qc = useQueryClient();
  const { theme, toggle } = useTheme();
  const [menuOpen, setMenuOpen] = useState(false);
  const connected = useRealtime(me.id, onRevoked);

  const counters = useQuery({ queryKey: ['counters'], queryFn: () => get<Record<string, number>>('/tickets/counters'), refetchInterval: 60_000 });
  const profile = useQuery({ queryKey: ['me', 'profile'], queryFn: () => get<{ status: string }>('/me/profile') });
  const setStatus = useMutation({
    mutationFn: (status: string) => put('/me/status', { status }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['me', 'profile'] }),
  });

  useEffect(() => setMenuOpen(false), [pathname]);
  useEffect(() => {
    const unread = (counters.data?.unread ?? 0) + (counters.data?.waiting ?? 0);
    document.title = unread ? `(${unread}) Forvant Atendimento` : 'Forvant Atendimento';
  }, [counters.data]);

  const canSettings = ['settings.manage', 'user.manage', 'department.manage', 'channel.manage', 'quickreply.manage', 'tag.manage', 'audit.read'].some(can) || me.supervisedDepartmentIds.length > 0;
  const nav = [
    { href: '/atendimentos', icon: 'x-mensagem', label: 'Atendimentos', count: counters.data ? counters.data.unread + counters.data.waiting : 0 },
    can('report.view') && { href: '/painel', icon: 'painel', label: 'Painel' },
    can('contact.read') && { href: '/clientes', icon: 'empresa', label: 'Clientes' },
    canSettings && { href: '/configuracoes', icon: 'config', label: 'Configurações', group: 'Administração' },
  ].filter(Boolean) as { href: string; icon: string; label: string; count?: number; group?: string }[];

  async function logout() {
    await post('/auth/logout').catch(() => {});
    qc.clear();
    router.replace('/entrar');
  }

  return (
    <div className={`fv-escritorio${menuOpen ? ' fv-menu-aberto' : ''}`}>
      <a className="fv-pular" href="#conteudo">Ir para o conteúdo</a>
      <div className="fv-app">
        <aside className="fv-trilho" id="fv-trilho" aria-label="Menu principal">
          <div className="fv-trilho-marca">
            <Link className="fv-trilho-icone" href="/atendimentos" aria-hidden tabIndex={-1}><img src="/forvant-ui/img/forvant-icone.png" alt="" /></Link>
            <Link className="fv-trilho-logo" href="/atendimentos" aria-label="Forvant Atendimento — início"><img src="/forvant-ui/img/forvant-logo-branco.png" alt="Forvant" /></Link>
          </div>
          <nav aria-label="Módulos">
            {nav.map((n) => (
              <span key={n.href} className="at-nav-item">
                {n.group ? <div className="fv-trilho-grupo">{n.group}</div> : null}
                <Link href={n.href} className={pathname.startsWith(n.href) ? 'fv-ativo' : undefined} aria-current={pathname.startsWith(n.href) ? 'page' : undefined} title={n.label}>
                  <Icon name={n.icon} />
                  <span className="fv-rot">{n.label}</span>
                  {n.count ? <em className="fv-contador">{n.count > 99 ? '99+' : n.count}</em> : null}
                </Link>
              </span>
            ))}
          </nav>
          <div className="fv-trilho-rodape">
            <Link href="/perfil" title="Meu perfil"><Icon name="usuarios" /><span className="fv-rot">Meu perfil</span></Link>
            <button type="button" onClick={logout} title="Sair"><Icon name="sair" /><span className="fv-rot">Sair</span></button>
          </div>
        </aside>
        {menuOpen ? <div className="at-cortina" onClick={() => setMenuOpen(false)} aria-hidden /> : null}

        <div className="fv-area">
          <header className="fv-topo">
            <button type="button" className="fv-btn-menu" aria-controls="fv-trilho" aria-expanded={menuOpen} aria-label="Abrir menu" onClick={() => setMenuOpen(!menuOpen)}><Icon name="menu" /></button>
            <div className="fv-contexto">
              <label className={`fv-contexto-item at-status-${profile.data?.status ?? 'offline'}`}>
                <span className={`at-presenca at-presenca-${profile.data?.status ?? 'offline'}`} aria-hidden />
                <span className="fv-sr">Meu status</span>
                <select value={profile.data?.status ?? 'offline'} onChange={(e) => setStatus.mutate(e.target.value)} aria-label="Meu status de atendimento">
                  {Object.entries(USER_STATUS_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </label>
              {!connected ? <span className="fv-tag fv-alerta" role="status"><Icon name="alerta" />Reconectando…</span> : null}
            </div>
            <div className="fv-usuario">
              <button type="button" className="fv-btn fv-discreto at-btn-ic" onClick={toggle} aria-label={theme === 'escuro' ? 'Usar tema claro' : 'Usar tema escuro'} title={theme === 'escuro' ? 'Tema claro' : 'Tema escuro'}>
                <Icon name={theme === 'escuro' ? 'x-sol' : 'x-lua'} />
              </button>
              <Notifications />
              <Link href="/perfil" className="at-usuario-link">
                <Avatar name={me.displayName} />
                <span className="fv-usuario-txt"><strong>{me.displayName}</strong><small>{me.role.name}</small></span>
              </Link>
            </div>
          </header>
          <main className="fv-conteudo at-conteudo" id="conteudo" tabIndex={-1}>{children}</main>
        </div>
      </div>
    </div>
  );
}

function Notifications() {
  const qc = useQueryClient();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const q = useQuery({ queryKey: ['notifications'], queryFn: () => get<{ items: Notification[]; unread: number }>('/notifications'), refetchInterval: 120_000 });
  const read = useMutation({ mutationFn: (ids?: string[]) => post('/notifications/read', ids ? { ids } : {}), onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }) });

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [open]);

  const unread = q.data?.unread ?? 0;
  return (
    <div className="at-pop-ancora" ref={ref}>
      <button type="button" className="fv-btn fv-discreto at-btn-ic" aria-haspopup="true" aria-expanded={open} onClick={() => {
        setOpen(!open);
        if (!open && 'Notification' in window && Notification.permission === 'default') Notification.requestPermission().catch(() => {});
      }} aria-label={`Notificações${unread ? ` (${unread} não lidas)` : ''}`}>
        <Icon name="sino" />
        {unread ? <em className="fv-contador at-contador-sino">{unread > 9 ? '9+' : unread}</em> : null}
      </button>
      {open ? (
        <div className="at-pop at-pop-notif" role="dialog" aria-label="Notificações">
          <div className="at-pop-cab">
            <strong>Notificações</strong>
            {unread ? <button className="fv-btn fv-discreto fv-peq" onClick={() => read.mutate(undefined)}>Marcar todas como lidas</button> : null}
          </div>
          {q.data?.items.length ? (
            <ul className="at-notif-lista">
              {q.data.items.map((n) => (
                <li key={n.id} className={n.readAt ? '' : 'at-nao-lida'}>
                  <button type="button" onClick={() => {
                    if (!n.readAt) read.mutate([n.id]);
                    setOpen(false);
                    if (n.ticketId) router.push(`/atendimentos?t=${n.ticketId}`);
                  }}>
                    <strong>{n.title}</strong>
                    {n.body ? <span>{n.body}</span> : null}
                    <small>{fmtRelative(n.createdAt)}</small>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <div className="fv-vazio"><Icon name="sino" />Nenhuma notificação.</div>
          )}
        </div>
      ) : null}
    </div>
  );
}
