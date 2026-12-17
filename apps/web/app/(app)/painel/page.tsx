'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { errorMessage, get, patch, qs } from '@/lib/api';
import { fmtDate, fmtDateTime, fmtMinutes, WEEKDAYS } from '@/lib/format';
import { useDepartments, useUsers } from '@/lib/queries';
import { useCan } from '@/lib/session';
import { Icon } from '@/components/Icon';
import { useToast } from '@/components/Toast';
import { ReasonDialog } from '@/components/central/TicketHeader';
import { Empty, ErrorBox, Loading } from '@/components/ui';

type Dash = {
  period: { from: string; to: string };
  totals: { total: number; open: number; closed: number; cancelled: number; waiting: number; overdue: number; nearDue: number; active: number; transfers: number; onlineAgents: number; avgFirstResponseMin: number | null; avgResolutionMin: number | null; slaCompliance: number | null; satisfaction: number | null; ratings: number };
  byDepartment: { id: string; name: string; total: number; open: number; closed: number; overdue: number; avgFirstResponseMin: number | null }[];
  byUser: { id: string; name: string; total: number; open: number; closed: number; avgFirstResponseMin: number | null; avgResolutionMin: number | null; satisfaction: number | null }[];
  heatmap: { dow: number; hour: number; n: number }[];
  daily: { day: string; opened: number; closed: number }[];
  ratings: { score: number; n: number }[];
};

const PRESETS = [{ d: 7, l: '7 dias' }, { d: 30, l: '30 dias' }, { d: 90, l: '90 dias' }];
const pct = (v: number | null) => (v === null || v === undefined ? '—' : `${Math.round(v * 100)}%`);

export default function PainelPage() {
  const can = useCan();
  const [tab, setTab] = useState<'ind' | 'pesq'>('ind');
  const [days, setDays] = useState(30);
  const [dep, setDep] = useState('');
  const [user, setUser] = useState('');
  const deps = useDepartments();
  const users = useUsers();
  const range = useMemo(() => ({ from: new Date(Date.now() - days * 86400000).toISOString(), to: new Date(Date.now() + 60000).toISOString() }), [days]);
  const filters = { ...range, departmentId: dep || undefined, userId: user || undefined };

  return (
    <div className="at-pagina">
      <div className="fv-cabecalho-pagina">
        <div><h1>Painel</h1><p className="fv-sub">Indicadores de atendimento, SLA e satisfação.</p></div>
        <div className="fv-acoes">
          {can('report.export') ? ['csv', 'xlsx', 'pdf'].map((f) => (
            <a key={f} className="fv-btn" href={`/api/v1/reports/tickets.${f}${qs(filters)}`} download><Icon name="baixar" />{f.toUpperCase()}</a>
          )) : null}
        </div>
      </div>
      <div className="fv-ferramentas">
        <div className="fv-chips" role="group" aria-label="Período">
          {PRESETS.map((p) => <button key={p.d} className="fv-chip" aria-pressed={days === p.d} onClick={() => setDays(p.d)}>{p.l}</button>)}
        </div>
        <select className="fv-input" style={{ maxWidth: 260 }} value={dep} onChange={(e) => setDep(e.target.value)} aria-label="Departamento">
          <option value="">Todos os departamentos</option>
          {deps.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
        <select className="fv-input" style={{ maxWidth: 240 }} value={user} onChange={(e) => setUser(e.target.value)} aria-label="Atendente">
          <option value="">Todos os atendentes</option>
          {users.data?.map((u) => <option key={u.id} value={u.id}>{u.displayName}</option>)}
        </select>
        {can('survey.manage') ? (
          <div className="fv-abas" style={{ marginLeft: 'auto' }} role="tablist">
            <button role="tab" aria-selected={tab === 'ind'} onClick={() => setTab('ind')}>Indicadores</button>
            <button role="tab" aria-selected={tab === 'pesq'} onClick={() => setTab('pesq')}>Pesquisas de satisfação</button>
          </div>
        ) : null}
      </div>
      {tab === 'ind' ? <Indicators filters={filters} /> : <Surveys filters={filters} />}
    </div>
  );
}

function Indicators({ filters }: { filters: Record<string, string | undefined> }) {
  const q = useQuery({ queryKey: ['dashboard', filters], queryFn: () => get<Dash>('/dashboard', filters), refetchInterval: 60_000 });
  const [table, setTable] = useState(false);
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} onRetry={() => q.refetch()} />;
  const d = q.data!;
  const t = d.totals;
  const maxDaily = Math.max(1, ...d.daily.map((x) => Math.max(x.opened, x.closed)));
  const maxDep = Math.max(1, ...d.byDepartment.map((x) => x.total));
  const maxHeat = Math.max(1, ...d.heatmap.map((x) => x.n));
  const totalRatings = d.ratings.reduce((s, r) => s + r.n, 0);

  return (
    <>
      <div className="fv-grade fv-g4 fv-espaco">
        <div className="fv-kpi"><div className="fv-kpi-rot">Atendimentos no período</div><div className="fv-kpi-val">{t.total}</div><div className="fv-kpi-det">{t.closed} encerrados · {t.transfers} transferências</div></div>
        <div className="fv-kpi"><div className="fv-kpi-rot">Em aberto agora</div><div className="fv-kpi-val">{t.active}</div><div className="fv-kpi-det">{t.waiting} aguardando atendente · {t.onlineAgents} atendentes disponíveis</div></div>
        <div className="fv-kpi"><div className="fv-kpi-rot">Prazo (SLA)</div><div className="fv-kpi-val">{pct(t.slaCompliance)}</div><div className="fv-kpi-det">{t.overdue} atrasados · {t.nearDue} perto de vencer</div></div>
        <div className="fv-kpi fv-destaque"><div className="fv-kpi-rot">Satisfação</div><div className="fv-kpi-val">{t.satisfaction === null ? '—' : `${t.satisfaction.toFixed(1)} / 5`}</div><div className="fv-kpi-det">{t.ratings} avaliações</div></div>
      </div>
      <div className="fv-grade fv-g2 fv-espaco">
        <div className="fv-kpi"><div className="fv-kpi-rot">Tempo médio de 1ª resposta</div><div className="fv-kpi-val">{fmtMinutes(t.avgFirstResponseMin)}</div><div className="fv-kpi-det">em horário útil</div></div>
        <div className="fv-kpi"><div className="fv-kpi-rot">Tempo médio de solução</div><div className="fv-kpi-val">{fmtMinutes(t.avgResolutionMin)}</div><div className="fv-kpi-det">da abertura ao encerramento</div></div>
      </div>

      <section className="fv-card">
        <div className="fv-card-titulo">
          <h2>Abertos e encerrados por dia</h2>
          <button className="fv-btn fv-peq" onClick={() => setTable(!table)} aria-pressed={table}><Icon name="tabela" />{table ? 'Ver gráfico' : 'Ver tabela'}</button>
        </div>
        {!d.daily.length ? <Empty title="Sem atendimentos no período" /> : table ? (
          <div className="fv-rolagem"><table className="fv-tabela"><thead><tr><th>Dia</th><th className="fv-num">Abertos</th><th className="fv-num">Encerrados</th></tr></thead>
            <tbody>{d.daily.map((x) => <tr key={x.day}><td>{fmtDate(x.day + 'T12:00:00')}</td><td className="fv-num">{x.opened}</td><td className="fv-num">{x.closed}</td></tr>)}</tbody></table></div>
        ) : (
          <>
            <div className="at-colunas" role="img" aria-label="Gráfico de atendimentos abertos e encerrados por dia">
              {d.daily.map((x) => (
                <div key={x.day} className="at-coluna-dia" title={`${fmtDate(x.day + 'T12:00:00')}: ${x.opened} abertos, ${x.closed} encerrados`}>
                  <span className="at-c-ab" style={{ height: `${(x.opened / maxDaily) * 100}%` }} />
                  <span className="at-c-fe" style={{ height: `${(x.closed / maxDaily) * 100}%` }} />
                </div>
              ))}
            </div>
            <div className="at-legenda"><span><i className="at-c-ab" />Abertos</span><span><i className="at-c-fe" />Encerrados</span><span>máx. {maxDaily}/dia</span></div>
          </>
        )}
      </section>

      <div className="fv-grade fv-g2">
        <section className="fv-card">
          <h2>Por departamento</h2>
          {d.byDepartment.length ? (
            <div className="at-grafico-barras">
              {d.byDepartment.map((x) => (
                <div className="at-barra" key={x.id} title={`${x.name}: ${x.total} atendimentos, ${x.open} abertos, ${x.overdue} atrasados, 1ª resposta média ${fmtMinutes(x.avgFirstResponseMin)}`}>
                  <span>{x.name}</span>
                  <span className="at-barra-trilho"><span style={{ width: `${(x.total / maxDep) * 100}%` }} /></span>
                  <strong className="fv-num">{x.total}</strong>
                </div>
              ))}
            </div>
          ) : <Empty title="Sem dados" />}
        </section>
        <section className="fv-card">
          <h2>Avaliações (1 a 5)</h2>
          {totalRatings ? (
            <div className="at-grafico-barras">
              {[5, 4, 3, 2, 1].map((s) => {
                const n = d.ratings.find((r) => r.score === s)?.n ?? 0;
                return (
                  <div className="at-barra" key={s} title={`Nota ${s}: ${n} avaliações`}>
                    <span>{'★'.repeat(s)}</span>
                    <span className="at-barra-trilho"><span style={{ width: `${(n / totalRatings) * 100}%` }} /></span>
                    <strong className="fv-num">{n}</strong>
                  </div>
                );
              })}
            </div>
          ) : <Empty title="Nenhuma avaliação no período" />}
        </section>
      </div>

      <section className="fv-card fv-flush">
        <div className="fv-card-cab"><h2>Por atendente</h2></div>
        <div className="fv-rolagem">
          <table className="fv-tabela fv-responsiva">
            <thead><tr><th>Atendente</th><th className="fv-num">Atendimentos</th><th className="fv-num">Abertos</th><th className="fv-num">Encerrados</th><th className="fv-num">1ª resposta</th><th className="fv-num">Solução</th><th className="fv-num">Satisfação</th></tr></thead>
            <tbody>
              {d.byUser.length ? d.byUser.map((u) => (
                <tr key={u.id}>
                  <td className="fv-cel-principal"><strong>{u.name}</strong></td>
                  <td className="fv-num" data-rot="Atendimentos">{u.total}</td><td className="fv-num" data-rot="Abertos">{u.open}</td><td className="fv-num" data-rot="Encerrados">{u.closed}</td>
                  <td className="fv-num" data-rot="1ª resposta">{fmtMinutes(u.avgFirstResponseMin)}</td><td className="fv-num" data-rot="Solução">{fmtMinutes(u.avgResolutionMin)}</td>
                  <td className="fv-num" data-rot="Satisfação">{u.satisfaction === null ? '—' : u.satisfaction.toFixed(1)}</td>
                </tr>
              )) : <tr><td colSpan={7} className="fv-mudo">Sem dados no período.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      <section className="fv-card">
        <h2>Horários de maior demanda</h2>
        <p className="fv-sub at-mb">Mensagens de abertura por dia da semana e hora (horário de Brasília). Mais escuro = mais atendimentos (máximo {maxHeat}).</p>
        <div className="at-calor" role="img" aria-label="Mapa de calor de abertura de atendimentos por dia e hora">
          <span className="at-calor-rot" />
          {Array.from({ length: 24 }, (_, h) => <span key={h} className="at-calor-rot" style={{ justifyContent: 'center' }}>{h % 3 === 0 ? h : ''}</span>)}
          {WEEKDAYS.map((w, dow) => (
            <HeatRow key={w} label={w.slice(0, 3)} cells={Array.from({ length: 24 }, (_, h) => d.heatmap.find((x) => x.dow === dow && x.hour === h)?.n ?? 0)} max={maxHeat} />
          ))}
        </div>
      </section>
    </>
  );
}

function HeatRow({ label, cells, max }: { label: string; cells: number[]; max: number }) {
  return (
    <>
      <span className="at-calor-rot">{label}</span>
      {cells.map((n, h) => <div key={h} title={`${label} ${h}h: ${n}`} style={{ opacity: n ? 0.15 + 0.85 * (n / max) : 0.06 }} />)}
    </>
  );
}

type Survey = { id: string; score: number | null; comment: string | null; sentAt: string; answeredAt: string | null; followUpNote: string | null; ticketId: string; ticket: { protocol: string; contact: { name: string }; assignee: { displayName: string } | null } };
function Surveys({ filters }: { filters: Record<string, string | undefined> }) {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['surveys', filters], queryFn: () => get<Survey[]>('/surveys', filters) });
  const [onlyLow, setOnlyLow] = useState(false);
  const [target, setTarget] = useState<string | null>(null);
  const follow = useMutation({
    mutationFn: ({ id, note }: { id: string; note: string }) => patch(`/surveys/${id}`, { followUpNote: note }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['surveys'] }); setTarget(null); toast('Tratativa registrada.'); },
    onError: (e) => toast(errorMessage(e), 'erro'),
  });
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} />;
  const rows = (q.data ?? []).filter((s) => !onlyLow || (s.score !== null && s.score <= 2));
  return (
    <section className="fv-card fv-flush">
      <div className="fv-card-cab">
        <h2>Pesquisas de satisfação</h2>
        <label className="fv-check"><input type="checkbox" checked={onlyLow} onChange={(e) => setOnlyLow(e.target.checked)} />Somente notas 1 e 2</label>
      </div>
      <div className="fv-rolagem">
        <table className="fv-tabela fv-responsiva">
          <thead><tr><th>Protocolo</th><th>Cliente</th><th>Atendente</th><th>Nota</th><th>Comentário</th><th>Tratativa</th></tr></thead>
          <tbody>
            {rows.length ? rows.map((s) => (
              <tr key={s.id}>
                <td className="fv-cel-principal"><div className="fv-cel-nome"><Link href={`/atendimentos?t=${s.ticketId}`}><strong>{s.ticket.protocol}</strong></Link><small>{fmtDateTime(s.sentAt)}</small></div></td>
                <td data-rot="Cliente">{s.ticket.contact.name}</td>
                <td data-rot="Atendente">{s.ticket.assignee?.displayName ?? '—'}</td>
                <td data-rot="Nota">{s.score === null ? <span className="fv-tag">sem resposta</span> : <span className={`fv-tag ${s.score <= 2 ? 'fv-erro' : s.score === 3 ? 'fv-alerta' : 'fv-ok'}`}>{s.score} / 5</span>}</td>
                <td data-rot="Comentário">{s.comment ?? '—'}</td>
                <td data-rot="Tratativa">{s.followUpNote ?? (s.score !== null && s.score <= 2 ? (
                  <button className="fv-btn fv-peq" onClick={() => setTarget(s.id)}>Registrar</button>
                ) : '—')}</td>
              </tr>
            )) : <tr><td colSpan={6} className="fv-mudo">Nenhuma pesquisa no período.</td></tr>}
          </tbody>
        </table>
      </div>
      {target ? <ReasonDialog title="Tratativa da avaliação" label="O que foi feito com o cliente?" confirm="Registrar" busy={follow.isPending} onClose={() => setTarget(null)} onSubmit={(note) => follow.mutate({ id: target, note })} /> : null}
    </section>
  );
}
