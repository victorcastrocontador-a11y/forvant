import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Download, XCircle } from 'lucide-react';
import { useStore } from '../../../store/StoreContext';
import { Button, Card, PageHeader, Toggle } from '../../../components/ui';
import { DateRange, ReportMeta } from '../../../components/admin/AccountingUi';
import { useToast } from '../../../components/Toast';
import { round2, trialBalance } from '../../../lib/accounting';
import { downloadCsv, num } from '../../../lib/csv';
import { cls, fmtDate, isoDate, money, today } from '../../../lib/format';

export default function TrialBalance() {
  const { db, api } = useStore();
  const toast = useToast();
  const [from, setFrom] = useState(isoDate(new Date(today().getFullYear(), today().getMonth(), 1)));
  const [to, setTo] = useState(isoDate(today()));
  const [hideZero, setHideZero] = useState(true);
  const [onlyAnalytic, setOnlyAnalytic] = useState(false);
  const rows = useMemo(() => trialBalance(db, from, to), [db, from, to]);
  const visible = rows.filter((r) => (!hideZero || r.opening || r.debit || r.credit || r.closing) && (!onlyAnalytic || !r.acc.synthetic));
  const analytic = rows.filter((r) => !r.acc.synthetic);
  const tD = round2(analytic.reduce((a, r) => a + r.debit, 0));
  const tC = round2(analytic.reduce((a, r) => a + r.credit, 0));
  const ok = Math.abs(tD - tC) < 0.01;

  const exportCsv = () => {
    downloadCsv(`balancete-${from}-a-${to}.csv`, [['Conta', 'Nome', 'Saldo anterior', 'Débitos', 'Créditos', 'Saldo atual'], ...visible.map((r) => [r.acc.code, r.acc.name, num(r.opening), num(r.debit), num(r.credit), num(r.closing)])]);
    api.logExport(`Balancete ${from} a ${to}`);
    toast.success('Balancete exportado');
  };

  return (
    <div>
      <PageHeader title="Balancete de verificação" subtitle="Saldos por conta: anterior, movimentos e atual. Os saldos batem com o diário e o razão." crumbs={[{ label: 'Contabilidade' }, { label: 'Balancete' }]} actions={<Button variant="outline" icon={Download} onClick={exportCsv}>Exportar</Button>} />
      <Card>
        <div className="mb-4 flex flex-wrap items-center gap-4">
          <DateRange from={from} to={to} onFrom={setFrom} onTo={setTo} />
          <Toggle checked={hideZero} onChange={setHideZero} label="Ocultar contas zeradas" />
          <Toggle checked={onlyAnalytic} onChange={setOnlyAnalytic} label="Só analíticas" />
          <span className={cls('ml-auto flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold', ok ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700')}>
            {ok ? <CheckCircle2 className="h-4 w-4" /> : <XCircle className="h-4 w-4" />} Débitos {money(tD)} {ok ? '=' : '≠'} Créditos {money(tC)}
          </span>
        </div>
        <div className="-mx-5 overflow-x-auto">
          <table className="w-full min-w-[820px] text-sm">
            <thead><tr className="border-b border-slate-100 text-left text-[11px] uppercase tracking-wide text-ink-muted [&>th]:px-5 [&>th]:py-2"><th>Conta</th><th className="text-right">Saldo anterior</th><th className="text-right">Débitos</th><th className="text-right">Créditos</th><th className="text-right">Saldo atual</th></tr></thead>
            <tbody className="divide-y divide-slate-50">
              {visible.map((r) => (
                <tr key={r.acc.code} className={cls('[&>td]:px-5 [&>td]:py-1.5', r.acc.synthetic && 'bg-slate-50/60 font-bold')}>
                  <td>
                    <span style={{ paddingLeft: (r.acc.code.split('.').length - 1) * 14 }}>
                      <span className="mr-2 font-mono text-xs text-ink-muted">{r.acc.code}</span>
                      {r.acc.synthetic ? r.acc.name : <Link to={`/admin/razao?conta=${r.acc.code}&de=${from}&ate=${to}`} className="hover:text-royal-600 hover:underline">{r.acc.name}</Link>}
                    </span>
                  </td>
                  <td className="text-right tabular-nums">{money(r.opening)}</td>
                  <td className="text-right tabular-nums">{r.debit ? money(r.debit) : '—'}</td>
                  <td className="text-right tabular-nums">{r.credit ? money(r.credit) : '—'}</td>
                  <td className={cls('text-right tabular-nums', r.closing < 0 && 'text-rose-600')}>{money(r.closing)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr className="border-t-2 border-slate-200 font-extrabold [&>td]:px-5 [&>td]:py-2"><td>Total dos movimentos (contas analíticas)</td><td /><td className="text-right tabular-nums">{money(tD)}</td><td className="text-right tabular-nums">{money(tC)}</td><td /></tr></tfoot>
          </table>
        </div>
        <ReportMeta period={`${fmtDate(from)} a ${fmtDate(to)}`} />
      </Card>
    </div>
  );
}
