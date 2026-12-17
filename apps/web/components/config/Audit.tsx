'use client';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { get, qs } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';
import { useUsers } from '@/lib/queries';
import { Icon } from '../Icon';
import { Empty, ErrorBox, Loading } from '../ui';

type Row = { id: string; action: string; entityType: string | null; entityId: string | null; actorUserId: string | null; actorName: string | null; ip: string | null; data: unknown; createdAt: string };

export function Audit() {
  const users = useUsers();
  const [f, setF] = useState({ action: '', actorId: '', entityType: '', from: '', to: '' });
  const [applied, setApplied] = useState(f);
  const [verify, setVerify] = useState(false);
  const v = useQuery({ queryKey: ['audit-verify'], queryFn: () => get<{ ok: boolean; checked: number; brokenAt?: string }>('/audit-logs/verify'), enabled: verify });
  const q = useInfiniteQuery({
    queryKey: ['audit', applied],
    queryFn: ({ pageParam }) => get<Row[]>(`/audit-logs${qs({ ...Object.fromEntries(Object.entries(applied).filter(([, x]) => x)), before: pageParam })}`),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => (last.length === 200 ? last[last.length - 1].id : undefined),
  });
  const rows = q.data?.pages.flat() ?? [];
  return (
    <>
      <section className="fv-card">
        <div className="fv-card-titulo">
          <h2>Trilha de auditoria</h2>
          <button className={`fv-btn${v.isFetching ? ' fv-carregando' : ''}`} onClick={() => (verify ? v.refetch() : setVerify(true))}><Icon name="escudo" />Verificar integridade</button>
        </div>
        {v.data ? (v.data.ok
          ? <div className="fv-msg fv-ok"><Icon name="ok" /><span>Cadeia íntegra: {v.data.checked} registro(s) verificados. Nenhuma alteração ou exclusão detectada.</span></div>
          : <div className="fv-msg fv-erro"><Icon name="erro" /><span>Inconsistência na cadeia a partir do registro #{v.data.brokenAt}. Acione o responsável pela segurança.</span></div>) : null}
        <form className="at-filtros-linha" onSubmit={(e) => { e.preventDefault(); setApplied(f); }}>
          <div className="fv-campo"><label htmlFor="a-ac">Ação</label><input id="a-ac" value={f.action} onChange={(e) => setF({ ...f, action: e.target.value })} placeholder="ex.: ticket.transfer" /></div>
          <div className="fv-campo"><label htmlFor="a-u">Usuário</label><select id="a-u" value={f.actorId} onChange={(e) => setF({ ...f, actorId: e.target.value })}><option value="">Todos</option>{users.data?.map((u) => <option key={u.id} value={u.id}>{u.displayName}</option>)}</select></div>
          <div className="fv-campo"><label htmlFor="a-e">Entidade</label><input id="a-e" value={f.entityType} onChange={(e) => setF({ ...f, entityType: e.target.value })} placeholder="ex.: ticket" /></div>
          <div className="fv-campo"><label htmlFor="a-f">De</label><input id="a-f" type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></div>
          <div className="fv-campo"><label htmlFor="a-t">Até</label><input id="a-t" type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></div>
          <button className="fv-btn fv-prim"><Icon name="x-filtro" />Filtrar</button>
        </form>
      </section>
      <section className="fv-card">
        {q.isLoading ? <Loading /> : q.error ? <ErrorBox error={q.error} /> : !rows.length ? <Empty icon="historico" title="Nenhum registro" /> : (
          <div className="fv-rolagem">
            <table className="fv-tabela">
              <thead><tr><th>Quando</th><th>Usuário</th><th>Ação</th><th>Entidade</th><th>IP</th><th>Detalhes</th></tr></thead>
              <tbody>{rows.map((r) => (
                <tr key={r.id}>
                  <td className="at-nowrap">{fmtDateTime(r.createdAt)}</td>
                  <td>{r.actorName ?? 'Sistema'}</td>
                  <td><code>{r.action}</code></td>
                  <td>{r.entityType}{r.entityId ? <div className="fv-mudo at-trunca">{r.entityId}</div> : null}</td>
                  <td className="fv-mudo">{r.ip ?? '—'}</td>
                  <td>{r.data ? <details><summary>ver</summary><pre className="at-json">{JSON.stringify(r.data, null, 2)}</pre></details> : '—'}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
        {q.hasNextPage ? <div className="fv-acoes at-mt"><button className={`fv-btn${q.isFetchingNextPage ? ' fv-carregando' : ''}`} onClick={() => q.fetchNextPage()}>Carregar mais</button></div> : null}
      </section>
    </>
  );
}
