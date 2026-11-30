import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { BookOpen, Download } from 'lucide-react';
import { useStore } from '../../../store/StoreContext';
import { Button, Card, EmptyState, PageHeader } from '../../../components/ui';
import { AccountSelect, DateRange, Pager, ReportMeta, usePaged } from '../../../components/admin/AccountingUi';
import { useToast } from '../../../components/Toast';
import { ledgerOf, ORIGIN_LABEL } from '../../../lib/accounting';
import { downloadCsv, num } from '../../../lib/csv';
import { cls, fmtDate, isoDate, money, today } from '../../../lib/format';

export default function Ledger() {
  const { db, api } = useStore();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const code = params.get('conta') ?? '1.1.1.02';
  const [from, setFrom] = useState(params.get('de') ?? `${today().getFullYear()}-01-01`);
  const [to, setTo] = useState(params.get('ate') ?? isoDate(today()));
  const data = useMemo(() => ledgerOf(db, code, from, to), [db, code, from, to]);
  const paged = usePaged(data.rows, 25);
  const deb = data.rows.reduce((a, r) => a + r.debit, 0);
  const cred = data.rows.reduce((a, r) => a + r.credit, 0);
  const closing = data.rows.at(-1)?.balance ?? data.opening;

  const exportCsv = () => {
    downloadCsv(`razao-${code}-${from}-a-${to}.csv`, [
      ['Data', 'Nº', 'Histórico', 'Origem', 'Débito', 'Crédito', 'Saldo'],
      ['', '', 'Saldo anterior', '', '', '', num(data.opening)],
      ...data.rows.map((r) => [fmtDate(r.e.competence), r.e.number, r.e.history, ORIGIN_LABEL[r.e.origin.type], num(r.debit), num(r.credit), num(r.balance)]),
    ]);
    api.logExport(`Razão ${code} ${from} a ${to}`);
    toast.success('Razão exportado');
  };

  return (
    <div>
      <PageHeader title="Livro razão" subtitle="Movimentação de uma conta com saldo corrido." crumbs={[{ label: 'Contabilidade' }, { label: 'Razão' }]} actions={<Button variant="outline" icon={Download} onClick={exportCsv}>Exportar razão</Button>} />
      <Card>
        <div className="mb-4 flex flex-col gap-2 lg:flex-row">
          <div className="lg:w-96"><AccountSelect value={code} analyticOnly={false} onChange={(v) => v && setParams({ conta: v, de: from, ate: to }, { replace: true })} /></div>
          <DateRange from={from} to={to} onFrom={setFrom} onTo={setTo} />
        </div>
        {data.acc ? (
          <>
            <div className="mb-4 grid gap-3 sm:grid-cols-4">
              {[['Saldo anterior', data.opening], ['Débitos', deb], ['Créditos', cred], ['Saldo final', closing]].map(([l, v]) => (
                <div key={l as string} className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-ink-muted">{l}</p><p className={cls('text-lg font-extrabold tabular-nums', (v as number) < 0 && 'text-rose-600')}>{money(v as number)}</p></div>
              ))}
            </div>
            <p className="mb-2 text-xs text-ink-muted">Natureza {data.acc.nature === 'D' ? 'devedora' : 'credora'}: saldo positivo = saldo normal da conta.</p>
            <div className="-mx-5 overflow-x-auto">
              <table className="w-full min-w-[760px] text-sm">
                <thead><tr className="border-b border-slate-100 text-left text-[11px] uppercase tracking-wide text-ink-muted [&>th]:px-5 [&>th]:py-2"><th>Data</th><th>Nº</th><th>Histórico</th><th className="text-right">Débito</th><th className="text-right">Crédito</th><th className="text-right">Saldo</th></tr></thead>
                <tbody className="divide-y divide-slate-50 [&>tr>td]:px-5 [&>tr>td]:py-2">
                  {paged.page === 1 && <tr className="bg-slate-50/60 font-semibold"><td colSpan={5}>Saldo anterior a {fmtDate(from)}</td><td className="text-right tabular-nums">{money(data.opening)}</td></tr>}
                  {paged.slice.map((r, i) => (
                    <tr key={i} className={r.e.status === 'estornado' ? 'text-ink-muted' : ''}>
                      <td className="whitespace-nowrap">{fmtDate(r.e.competence)}</td>
                      <td><Link to={`/admin/lancamentos`} className="font-mono text-royal-700">{r.e.number}</Link></td>
                      <td className="max-w-[360px] truncate" title={r.e.history}>{r.e.history}</td>
                      <td className="text-right tabular-nums">{r.debit ? money(r.debit) : ''}</td>
                      <td className="text-right tabular-nums">{r.credit ? money(r.credit) : ''}</td>
                      <td className={cls('text-right font-semibold tabular-nums', r.balance < 0 && 'text-rose-600')}>{money(r.balance)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!data.rows.length && <EmptyState icon={BookOpen} title="Sem movimento no período" />}
            <Pager {...paged} />
            <ReportMeta period={`${fmtDate(from)} a ${fmtDate(to)} · conta ${data.acc.code} ${data.acc.name}`} />
          </>
        ) : (
          <EmptyState icon={BookOpen} title="Escolha uma conta" />
        )}
      </Card>
    </div>
  );
}
