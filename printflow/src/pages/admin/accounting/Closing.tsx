import { useMemo, useState } from 'react';
import { CheckCircle2, Lock, LockOpen, RotateCcw, Scale, XCircle } from 'lucide-react';
import { attempt, canCloseBooks, useCurrentUser, useStore } from '../../../store/StoreContext';
import { Button, Card, CardHeader, ConfirmDialog, Field, Modal, PageHeader, Select, Textarea } from '../../../components/ui';
import { accountLabel, monthLabel } from '../../../components/admin/AccountingUi';
import { useToast } from '../../../components/Toast';
import { closingChecks, closingSimulation, isYearClosed, monthChecks, ym } from '../../../lib/accounting';
import { cls, fmtDateTime, money, today } from '../../../lib/format';

export default function Closing() {
  const { db, api } = useStore();
  const user = useCurrentUser();
  const toast = useToast();
  const allowed = canCloseBooks(user.role);
  const t = today();
  const [year, setYear] = useState(t.getFullYear() - 1);
  const [sel, setSel] = useState(ym(new Date(t.getFullYear(), t.getMonth() - 1, 1)));
  const [reopen, setReopen] = useState(false);
  const [reason, setReason] = useState('');
  const [confirmYear, setConfirmYear] = useState(false);
  const [revYear, setRevYear] = useState(false);

  const years = [t.getFullYear() - 1, t.getFullYear()];
  const months = (y: number) => Array.from({ length: 12 }, (_, i) => `${y}-${String(i + 1).padStart(2, '0')}`);
  const checks = monthChecks(db, sel);
  const p = db.periods[sel];
  const closed = p?.status === 'fechado';
  const future = sel > ym(t);
  const yChecks = useMemo(() => closingChecks(db, year), [db, year]);
  const sim = useMemo(() => closingSimulation(db, year), [db, year]);
  const yClosed = isYearClosed(db, year);
  const yc = db.yearCloses.find((y) => y.year === year && !y.reversed);
  const yearEnded = `${year}-12-31` <= `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;

  const Check = ({ c }: { c: { label: string; ok: boolean; detail: string } }) => (
    <li className="flex items-center gap-2 text-sm">
      {c.ok ? <CheckCircle2 className="h-4 w-4 text-emerald-500" /> : <XCircle className="h-4 w-4 text-rose-500" />}
      <span className="flex-1">{c.label}</span>
      <span className={cls('text-xs', c.ok ? 'text-ink-muted' : 'font-semibold text-rose-600')}>{c.detail}</span>
    </li>
  );

  return (
    <div>
      <PageHeader title="Fechamento de períodos" subtitle="Fechamento mensal com conferências, reabertura justificada e encerramento (zeramento) anual." crumbs={[{ label: 'Contabilidade' }, { label: 'Fechamento' }]} />
      {!allowed && <p className="mb-4 flex items-center gap-2 rounded-xl bg-slate-100 p-3 text-sm text-ink-soft"><Lock className="h-4 w-4" /> Apenas Administrador ou Contabilidade podem fechar, reabrir e encerrar exercícios. Troque o perfil no topo.</p>}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <Card>
          <CardHeader title="Períodos mensais" subtitle="Clique num mês para ver as conferências" icon={Lock} />
          {years.map((y) => (
            <div key={y} className="mb-5">
              <p className="mb-2 flex items-center gap-2 text-sm font-bold">{y} {isYearClosed(db, y) && <span className="rounded-md bg-grape-50 px-2 py-0.5 text-[11px] text-grape-700">Exercício encerrado</span>}</p>
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-6 lg:grid-cols-12">
                {months(y).map((m) => {
                  const st = db.periods[m]?.status === 'fechado' || isYearClosed(db, y) ? 'fechado' : m > ym(t) ? 'futuro' : 'aberto';
                  return (
                    <button key={m} onClick={() => setSel(m)} className={cls('rounded-xl border-2 p-2 text-center text-xs transition', sel === m ? 'border-royal-600' : 'border-transparent', st === 'fechado' ? 'bg-slate-100 text-ink-soft' : st === 'futuro' ? 'bg-white text-ink-muted ring-1 ring-slate-100' : 'bg-emerald-50 text-emerald-800')}>
                      <span className="block font-bold capitalize">{monthLabel(m).split(' ')[0]}</span>
                      <span className="flex items-center justify-center gap-1 text-[10px]">{st === 'fechado' ? <><Lock className="h-3 w-3" />fechado</> : st === 'futuro' ? '—' : <><LockOpen className="h-3 w-3" />aberto</>}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </Card>

        <Card>
          <CardHeader title={`Competência ${monthLabel(sel)}`} subtitle={closed ? 'Período fechado — edições bloqueadas' : future ? 'Período futuro' : 'Período aberto'} icon={closed ? Lock : LockOpen} iconClass={closed ? 'bg-slate-100 text-ink-soft' : 'bg-emerald-50 text-emerald-600'} />
          <ul className="space-y-2">{checks.map((c) => <Check key={c.label} c={c} />)}</ul>
          <div className="mt-5">
            {closed ? (
              <Button variant="outline" icon={LockOpen} className="w-full" disabled={!allowed} onClick={() => { setReason(''); setReopen(true); }}>Reabrir período</Button>
            ) : (
              <Button icon={Lock} className="w-full" disabled={!allowed || future} onClick={() => attempt(() => api.closePeriod(sel), (m) => toast.error('Não foi possível fechar', m)) && toast.success('Período fechado', monthLabel(sel))}>Fechar {monthLabel(sel)}</Button>
            )}
          </div>
          {p?.log.length ? (
            <div className="mt-5">
              <p className="mb-2 text-xs font-bold uppercase tracking-wide text-ink-muted">Histórico</p>
              <ul className="space-y-1.5 text-xs text-ink-soft">
                {[...p.log].reverse().map((l, i) => <li key={i}><b className="capitalize">{l.action}</b> em {fmtDateTime(l.at)} por {l.by}{l.reason && ` — ${l.reason}`}</li>)}
              </ul>
            </div>
          ) : null}
        </Card>
      </div>

      <Card className="mt-6">
        <CardHeader title="Encerramento anual (zeramento)" subtitle="Encerra receitas, custos e despesas e transfere o resultado para Lucros acumulados" icon={Scale} iconClass="bg-grape-50 text-grape-600" action={<Select value={year} onChange={(e) => setYear(Number(e.target.value))} className="w-28" aria-label="Exercício">{years.map((y) => <option key={y}>{y}</option>)}</Select>} />
        <div className="grid gap-6 lg:grid-cols-[320px_minmax(0,1fr)]">
          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-ink-muted">Conferências de {year}</p>
            <ul className="space-y-2">{yChecks.map((c) => <Check key={c.label} c={c} />)}<Check c={{ label: 'Exercício terminado', ok: yearEnded, detail: yearEnded ? 'ok' : `após 31/12/${year}` }} /></ul>
            <div className="mt-5 rounded-2xl bg-slate-50 p-4">
              <p className="text-xs text-ink-muted">Resultado do exercício {year}</p>
              <p className={cls('text-2xl font-extrabold', sim.result >= 0 ? 'text-emerald-600' : 'text-rose-600')}>{money(sim.result)}</p>
              <p className="text-xs text-ink-muted">→ {accountLabel(db.accounts, db.accountingMap.retainedEarnings)}</p>
            </div>
            {yc ? (
              <div className="mt-4 space-y-2">
                <p className="rounded-xl bg-grape-50 p-3 text-xs text-grape-800">Encerrado em {fmtDateTime(yc.at)} por {yc.by} — lançamento nº {db.journal.find((e) => e.id === yc.entryId)?.number}.</p>
                <Button variant="outline" icon={RotateCcw} className="w-full" disabled={!allowed} onClick={() => { setReason(''); setRevYear(true); }}>Estornar encerramento</Button>
              </div>
            ) : (
              <Button variant="gradient" className="mt-4 w-full" icon={Scale} disabled={!allowed || yClosed || !yearEnded || yChecks.some((c) => !c.ok) || !sim.lines.length} onClick={() => setConfirmYear(true)}>Encerrar exercício {year}</Button>
            )}
            {db.yearCloses.filter((y) => y.reversed).map((y) => <p key={y.entryId} className="mt-2 text-[11px] text-ink-muted">Encerramento {y.year} estornado em {fmtDateTime(y.reversed!.at)} por {y.reversed!.by}: {y.reversed!.reason}</p>)}
          </div>
          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-ink-muted">Simulação do lançamento de encerramento ({sim.lines.length} linhas)</p>
            <div className="max-h-[420px] overflow-auto rounded-2xl border border-slate-100">
              <table className="w-full min-w-[520px] text-sm">
                <thead className="sticky top-0 bg-slate-50"><tr className="text-left text-[11px] uppercase text-ink-muted [&>th]:px-4 [&>th]:py-2"><th>Conta</th><th className="text-right">Débito</th><th className="text-right">Crédito</th></tr></thead>
                <tbody className="divide-y divide-slate-50">
                  {sim.lines.map((l, i) => <tr key={i} className={cls('[&>td]:px-4 [&>td]:py-1.5', l.account === db.accountingMap.retainedEarnings && 'bg-grape-50/60 font-bold')}><td>{accountLabel(db.accounts, l.account)}</td><td className="text-right tabular-nums">{l.debit ? money(l.debit) : ''}</td><td className="text-right tabular-nums">{l.credit ? money(l.credit) : ''}</td></tr>)}
                </tbody>
              </table>
              {!sim.lines.length && <p className="p-6 text-center text-sm text-ink-muted">{yClosed ? 'Contas de resultado já zeradas.' : 'Sem saldos de resultado.'}</p>}
            </div>
          </div>
        </div>
      </Card>

      <Modal open={reopen} onClose={() => setReopen(false)} size="sm" title={`Reabrir ${monthLabel(sel)}`} subtitle="A reabertura fica registrada com usuário, data e motivo." footer={<><Button variant="outline" onClick={() => setReopen(false)}>Voltar</Button><Button onClick={() => attempt(() => api.reopenPeriod(sel, reason), (m) => toast.error('Não foi possível reabrir', m)) && (toast.success('Período reaberto'), setReopen(false))}>Reabrir</Button></>}>
        <Field label="Motivo" required><Textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ex.: NF de fornecedor recebida com atraso" /></Field>
      </Modal>
      <Modal open={revYear} onClose={() => setRevYear(false)} size="sm" title={`Estornar encerramento ${year}`} subtitle="Gera lançamento inverso e libera um novo encerramento." footer={<><Button variant="outline" onClick={() => setRevYear(false)}>Voltar</Button><Button variant="danger" onClick={() => attempt(() => api.reverseYearClose(year, reason), (m) => toast.error('Erro', m)) && (toast.success('Encerramento estornado'), setRevYear(false))}>Estornar</Button></>}>
        <Field label="Motivo" required><Textarea value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      </Modal>
      <ConfirmDialog open={confirmYear} onClose={() => setConfirmYear(false)} danger={false} title={`Encerrar o exercício ${year}?`} confirmLabel="Encerrar exercício" message={<>Será gerado o lançamento de encerramento em 31/12/{year} zerando {sim.lines.length - 1} contas de resultado e transferindo <b>{money(sim.result)}</b> para Lucros acumulados. Todo o exercício ficará bloqueado; o histórico é preservado.</>} onConfirm={() => attempt(() => api.closeYear(year), (m) => toast.error('Não foi possível encerrar', m)) && toast.success(`Exercício ${year} encerrado`)} />
    </div>
  );
}
