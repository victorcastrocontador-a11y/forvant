'use client';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { get } from '@/lib/api';
import { fmtDue, fmtPhone, fmtRelative } from '@/lib/format';
import { deptName, useDepartments } from '@/lib/queries';
import type { Page, TicketListItem } from '@/lib/types';
import { Icon } from '../Icon';
import { Avatar, Empty, ErrorBox, Loading, PriorityTag, StatusTag } from '../ui';

export const VIEWS: { key: string; label: string; counter?: string }[] = [
  { key: 'mine', label: 'Meus', counter: 'mine' },
  { key: 'waiting', label: 'Fila', counter: 'waiting' },
  { key: 'all', label: 'Todos', counter: 'all' },
  { key: 'awaiting_customer', label: 'Aguardando cliente', counter: 'awaiting_customer' },
  { key: 'awaiting_internal', label: 'Aguardando equipe', counter: 'awaiting_internal' },
  { key: 'scheduled', label: 'Agendados', counter: 'scheduled' },
  { key: 'unread', label: 'Não lidos', counter: 'unread' },
  { key: 'favorites', label: 'Favoritos', counter: 'favorites' },
  { key: 'closed', label: 'Encerrados' },
];

export type ListFilters = { view: string; q: string; departmentId: string; priority: string };

export function TicketList({ filters, setFilters, selectedId, onSelect, onNew, canCreate }: {
  filters: ListFilters; setFilters: (f: ListFilters) => void; selectedId: string | null; onSelect: (id: string) => void; onNew: () => void; canCreate: boolean;
}) {
  const deps = useDepartments();
  const [search, setSearch] = useState(filters.q);
  const [showFilters, setShowFilters] = useState(!!filters.departmentId || !!filters.priority);
  useEffect(() => {
    const t = setTimeout(() => { if (search !== filters.q) setFilters({ ...filters, q: search }); }, 300);
    return () => clearTimeout(t);
  }, [search]); // eslint-disable-line react-hooks/exhaustive-deps

  const counters = useQuery({ queryKey: ['counters'], queryFn: () => get<Record<string, number>>('/tickets/counters') });
  const list = useInfiniteQuery({
    queryKey: ['tickets', filters],
    queryFn: ({ pageParam }) => get<Page<TicketListItem>>('/tickets', { view: filters.view, q: filters.q || undefined, departmentId: filters.departmentId || undefined, priority: filters.priority || undefined, cursor: pageParam, limit: 40 }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (p) => p.nextCursor ?? undefined,
    refetchInterval: 60_000,
  });
  const items = list.data?.pages.flatMap((p) => p.data) ?? [];

  return (
    <section className="at-col at-col-lista" aria-label="Lista de atendimentos">
      <div className="at-lista-topo">
        <div className="at-lista-titulo">
          <h1 className="at-h1">Atendimentos</h1>
          {canCreate ? <button className="fv-btn fv-prim fv-peq" onClick={onNew}><Icon name="mais" />Novo</button> : null}
        </div>
        <div className="at-busca-linha">
          <div className="fv-busca at-busca">
            <Icon name="busca" />
            <input className="fv-input" type="search" placeholder="Protocolo, nome, telefone, CNPJ…" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Buscar atendimentos" />
          </div>
          <button className={`fv-btn at-btn-ic${showFilters ? ' at-ativo' : ''}`} onClick={() => setShowFilters(!showFilters)} aria-pressed={showFilters} aria-label="Filtros" title="Filtros"><Icon name="x-filtro" /></button>
        </div>
        {showFilters ? (
          <div className="at-filtros">
            <select className="fv-input" value={filters.departmentId} onChange={(e) => setFilters({ ...filters, departmentId: e.target.value })} aria-label="Departamento">
              <option value="">Todos os departamentos</option>
              {deps.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
            <select className="fv-input" value={filters.priority} onChange={(e) => setFilters({ ...filters, priority: e.target.value })} aria-label="Prioridade">
              <option value="">Qualquer prioridade</option>
              <option value="urgent">Urgente</option><option value="high">Alta</option><option value="normal">Normal</option><option value="low">Baixa</option>
            </select>
          </div>
        ) : null}
        <div className="at-visoes" role="tablist" aria-label="Visões">
          {VIEWS.map((v) => {
            const n = v.counter ? counters.data?.[v.counter] : undefined;
            return (
              <button key={v.key} role="tab" aria-selected={filters.view === v.key} className="fv-chip" aria-pressed={filters.view === v.key} onClick={() => setFilters({ ...filters, view: v.key })}>
                {v.label}{n ? <span className="at-chip-n">{n}</span> : null}
              </button>
            );
          })}
        </div>
      </div>

      <div className="at-lista-rolagem">
        {list.isLoading ? <Loading /> : list.error ? <ErrorBox error={list.error} onRetry={() => list.refetch()} /> : !items.length ? (
          <Empty icon="inbox" title="Nenhum atendimento aqui">{filters.q ? 'Tente outra busca.' : 'Quando chegarem novas conversas, elas aparecem nesta lista.'}</Empty>
        ) : (
          <ul className="at-tickets">
            {items.map((t) => {
              const due = t.firstHumanResponseAt ? fmtDue(t.dueAt) : fmtDue(t.firstResponseDueAt);
              const late = !!t.slaBreachedAt || (due?.overdue && !t.slaPausedSince);
              return (
                <li key={t.id}>
                  <button className={`at-ticket${selectedId === t.id ? ' at-sel' : ''}${t.unreadCount ? ' at-nao-lido' : ''}`} onClick={() => onSelect(t.id)} aria-current={selectedId === t.id ? 'true' : undefined}>
                    <Avatar name={t.contact.name} tone="cliente" />
                    <span className="at-ticket-corpo">
                      <span className="at-ticket-l1">
                        <strong className="at-ticket-nome">{t.contact.name || fmtPhone(t.contact.phones[0]?.e164)}</strong>
                        <small className="at-ticket-hora">{fmtRelative(t.lastMessageAt ?? t.openedAt)}</small>
                      </span>
                      {t.company ? <span className="at-ticket-empresa">{t.company.tradeName || t.company.legalName}</span> : null}
                      <span className="at-ticket-previa">{t.lastMessagePreview || 'Sem mensagens'}</span>
                      <span className="at-ticket-l3">
                        <StatusTag status={t.status} />
                        <PriorityTag priority={t.priority} />
                        {late ? <span className="fv-tag fv-erro" title="Prazo de SLA vencido"><Icon name="relogio" />Atrasado</span> : null}
                        <span className="at-ticket-meta">{deptName(deps.data, t.currentDepartmentId)}{t.assignee ? ` · ${t.assignee.displayName}` : ' · sem responsável'}</span>
                      </span>
                    </span>
                    {t.unreadCount ? <em className="fv-contador at-ticket-n" aria-label={`${t.unreadCount} não lidas`}>{t.unreadCount}</em> : null}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {list.hasNextPage ? (
          <div className="at-centro at-p">
            <button className={`fv-btn fv-peq${list.isFetchingNextPage ? ' fv-carregando' : ''}`} onClick={() => list.fetchNextPage()}>Carregar mais</button>
          </div>
        ) : null}
      </div>
    </section>
  );
}
