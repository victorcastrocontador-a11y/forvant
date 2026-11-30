import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Download, XCircle } from 'lucide-react';
import { useStore } from '../../../store/StoreContext';
import { Button, Card, PageHeader } from '../../../components/ui';
import { ReportMeta } from '../../../components/admin/AccountingUi';
import { useToast } from '../../../components/Toast';
import { balanceSheet } from '../../../lib/accounting';
import { downloadCsv, num } from '../../../lib/csv';
import { cls, fmtDate, isoDate, money, today } from '../../../lib/format';

type Row = { code?: string; label: string; level: 0 | 1 | 2; a: number; b: number; drill?: boolean };

export default function BalanceSheet() {
  const { db, api } = useStore();
  const toast = useToast();
  const [asOf, setAsOf] = useState(isoDate(today()));
  const [cmp, setCmp] = useState(`${today().getFullYear() - 1}-12-31`);
  const A = useMemo(() => balanceSheet(db, asOf), [db, asOf]);
  const B = useMemo(() => balanceSheet(db, cmp), [db, cmp]);

  const acc = (code: string, level: 1 | 2): Row => ({ code, label: db.accounts.find((x) => x.code === code)?.name ?? code, level, a: A.bal(code), b: B.bal(code), drill: true });
  const children = (parent: string) => db.accounts.filter((x) => x.parent === parent);
  const section = (code: string) => [acc(code, 1), ...children(code).flatMap((c) => [acc(c.code, 2)])];

  const ativo: Row[] = [...section('1.1'), ...section('1.2')];
  const passivo: Row[] = [...section('2.1'), ...section('2.2')];
  const pl: Row[] = [
    ...children('3').map((c) => acc(c.code, 2)),
    { label: 'Resultado do exercício em aberto', level: 2, a: A.openResult, b: B.openResult },
  ];

  const exportCsv = () => {
    const rows = [...ativo, { label: 'TOTAL DO ATIVO', level: 0, a: A.assets, b: B.assets }, ...passivo, ...pl, { label: 'TOTAL PASSIVO + PL', level: 0, a: A.liabilities + A.equity, b: B.liabilities + B.equity }] as Row[];
    downloadCsv(`balanco-${asOf}.csv`, [['Conta', 'Descrição', fmtDate(asOf), fmtDate(cmp)], ...rows.map((r) => [r.code ?? '', r.label, num(r.a), num(r.b)])]);
    api.logExport(`Balanço patrimonial ${asOf} x ${cmp}`);
    toast.success('Balanço exportado');
  };

  const Table = ({ title, rows, total, totalB }: { title: string; rows: Row[]; total: number; totalB: number }) => (
    <Card>
      <div className="mb-3 flex items-end justify-between">
        <h2 className="text-lg font-extrabold">{title}</h2>
        <div className="grid grid-cols-2 gap-6 text-right text-[11px] font-semibold uppercase text-ink-muted"><span className="w-28">{fmtDate(asOf)}</span><span className="w-28">{fmtDate(cmp)}</span></div>
      </div>
      <ul className="divide-y divide-slate-50 text-sm">
        {rows.map((r, i) => (
          <li key={i} className={cls('flex items-center justify-between gap-3 py-1.5', r.level === 1 && 'font-bold')}>
            <span style={{ paddingLeft: r.level === 2 ? 16 : 0 }} className="min-w-0 truncate">
              {r.drill && r.code ? <Link to={`/admin/razao?conta=${r.code}&ate=${asOf}`} className="hover:text-royal-600 hover:underline">{r.label}</Link> : r.label}
            </span>
            <span className="grid shrink-0 grid-cols-2 gap-6 text-right tabular-nums">
              <span className={cls('w-28', r.a < 0 && 'text-rose-600')}>{money(r.a)}</span>
              <span className="w-28 text-ink-muted">{money(r.b)}</span>
            </span>
          </li>
        ))}
      </ul>
      <div className="mt-2 flex items-center justify-between border-t-2 border-slate-200 pt-2 font-extrabold">
        <span>Total</span>
        <span className="grid grid-cols-2 gap-6 text-right tabular-nums"><span className="w-28">{money(total)}</span><span className="w-28 text-ink-muted">{money(totalB)}</span></span>
      </div>
    </Card>
  );

  const ok = Math.abs(A.diff) < 0.01;
  return (
    <div>
      <PageHeader
        title="Balanço patrimonial"
        subtitle="Ativo, passivo e patrimônio líquido com comparação entre datas. Clique numa conta para ver os lançamentos."
        crumbs={[{ label: 'Contabilidade' }, { label: 'Balanço' }]}
        actions={<Button variant="outline" icon={Download} onClick={exportCsv}>Exportar</Button>}
      />
      <Card className="mb-6 flex flex-wrap items-center gap-4">
        <label className="flex items-center gap-2 text-sm">Posição em <input type="date" value={asOf} onChange={(e) => setAsOf(e.target.value)} className="h-10 rounded-xl border border-slate-200 px-3" /></label>
        <label className="flex items-center gap-2 text-sm">Comparar com <input type="date" value={cmp} onChange={(e) => setCmp(e.target.value)} className="h-10 rounded-xl border border-slate-200 px-3" /></label>
        <span className={cls('ml-auto flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold', ok ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700')}>
          {ok ? <CheckCircle2 className="h-4 w-4" /> : <XCircle className="h-4 w-4" />} Ativo {money(A.assets)} {ok ? '=' : '≠'} Passivo + PL {money(A.liabilities + A.equity)}
        </span>
      </Card>
      <div className="grid gap-6 xl:grid-cols-2">
        <Table title="Ativo" rows={ativo} total={A.assets} totalB={B.assets} />
        <div className="space-y-6">
          <Table title="Passivo" rows={passivo} total={A.liabilities} totalB={B.liabilities} />
          <Table title="Patrimônio líquido" rows={pl} total={A.equity} totalB={B.equity} />
          <Card className="flex items-center justify-between bg-slate-50 font-extrabold"><span>Passivo + PL</span><span className="tabular-nums">{money(A.liabilities + A.equity)}</span></Card>
        </div>
      </div>
      <ReportMeta period={`posição em ${fmtDate(asOf)}, comparada a ${fmtDate(cmp)}`} />
    </div>
  );
}
