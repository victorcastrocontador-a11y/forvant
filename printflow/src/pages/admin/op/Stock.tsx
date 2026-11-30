import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, PackagePlus, Printer, Warehouse } from 'lucide-react';
import { attempt, canSeeMoney, OP_PERM, useCurrentUser, useStore } from '../../../store/StoreContext';
import { Button, Card, CardHeader, Field, Input, Modal, PageHeader, Select } from '../../../components/ui';
import { Pager, usePaged } from '../../../components/admin/AccountingUi';
import { useToast } from '../../../components/Toast';
import { balanceOf } from '../../../lib/accounting';
import { cls, fmtDateTime, money } from '../../../lib/format';

export default function Stock() {
  const { db, api } = useStore();
  const user = useCurrentUser();
  const toast = useToast();
  const money_ = canSeeMoney(user.role);
  const [entry, setEntry] = useState<{ materialId: string; qty: string; unitCost: string; supplier: string; note: string } | null>(null);
  const [opFilter, setOpFilter] = useState('');
  const moves = db.stockMoves.filter((m) => !opFilter || m.opNumber === opFilter);
  const paged = usePaged(moves, 12);
  const value = db.materials.reduce((a, m) => a + m.stock * m.costPerSheet, 0);
  const accounting = balanceOf(db, '1.1.3.01');

  return (
    <div>
      <PageHeader title="Estoque e máquinas" subtitle="Materiais baixados pelos apontamentos das OPs, com lançamento contábil." crumbs={[{ label: 'Produção' }, { label: 'Estoque' }]} actions={OP_PERM.stock(user.role) && <Button icon={PackagePlus} onClick={() => setEntry({ materialId: db.materials[0].id, qty: '', unitCost: '', supplier: 'Papelaria Atacadista Norte', note: '' })}>Entrada de material</Button>} />
      {money_ && <p className={cls('mb-4 rounded-xl p-3 text-sm', Math.abs(value - accounting) < 0.01 ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-700')}>Valor do estoque físico {money(value)} · conta contábil 1.1.3.01 {money(accounting)} {Math.abs(value - accounting) < 0.01 ? '✓ conciliado' : '≠ divergente'}</p>}
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <Card>
          <CardHeader title="Materiais" icon={Warehouse} />
          <div className="-mx-5 overflow-x-auto">
            <table className="w-full min-w-[620px] text-sm">
              <thead><tr className="border-b border-slate-100 text-left text-[11px] uppercase text-ink-muted [&>th]:px-5 [&>th]:py-2"><th>Material</th><th>Formato</th><th className="text-right">Estoque (fl)</th><th className="text-right">Mínimo</th>{money_ && <th className="text-right">Custo/fl</th>}{money_ && <th className="text-right">Valor</th>}</tr></thead>
              <tbody className="divide-y divide-slate-50">{db.materials.map((m) => <tr key={m.id} className="[&>td]:px-5 [&>td]:py-2"><td className="font-semibold">{m.name}</td><td className="text-ink-soft">{m.sheetW} x {m.sheetH} cm</td><td className={cls('text-right font-bold tabular-nums', m.stock < m.minStock && 'text-rose-600')}>{m.stock.toLocaleString('pt-BR')}{m.stock < m.minStock && <AlertTriangle className="ml-1 inline h-3.5 w-3.5" />}</td><td className="text-right text-ink-muted">{m.minStock}</td>{money_ && <td className="text-right tabular-nums">{money(m.costPerSheet)}</td>}{money_ && <td className="text-right tabular-nums">{money(m.stock * m.costPerSheet)}</td>}</tr>)}</tbody>
            </table>
          </div>
        </Card>
        <Card>
          <CardHeader title="Máquinas" icon={Printer} />
          <ul className="space-y-2 text-sm">{db.machines.map((m) => <li key={m.id} className="rounded-xl border border-slate-100 p-3"><b>{m.name}</b> <span className="text-xs text-ink-muted">{m.sector}</span><span className="block text-xs text-ink-soft">Folha {m.minW}x{m.minH} a {m.maxW}x{m.maxH} cm · {m.maxColors} cores · {m.sheetsPerHour.toLocaleString('pt-BR')} fl/h{money_ && ` · ${money(m.hourCost)}/h`}</span></li>)}</ul>
        </Card>
      </div>
      <Card className="mt-6">
        <CardHeader title="Movimentações" subtitle="Cada consumo referencia a OP" action={<Select value={opFilter} onChange={(e) => setOpFilter(e.target.value)} className="w-48" aria-label="Filtrar por OP"><option value="">Todas as OPs</option>{[...new Set(db.stockMoves.map((m) => m.opNumber).filter(Boolean))].map((n) => <option key={n}>{n}</option>)}</Select>} />
        <div className="-mx-5 overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead><tr className="border-b border-slate-100 text-left text-[11px] uppercase text-ink-muted [&>th]:px-5 [&>th]:py-2"><th>Data</th><th>Material</th><th>Tipo</th><th className="text-right">Qtd (fl)</th><th>OP</th><th>Usuário</th><th>Observação</th></tr></thead>
            <tbody className="divide-y divide-slate-50">{paged.slice.map((m) => <tr key={m.id} className="[&>td]:px-5 [&>td]:py-2"><td className="whitespace-nowrap text-ink-soft">{fmtDateTime(m.at)}</td><td>{db.materials.find((x) => x.id === m.materialId)?.name}</td><td>{m.type}</td><td className={cls('text-right font-semibold tabular-nums', m.qty < 0 ? 'text-rose-600' : 'text-emerald-600')}>{m.qty > 0 ? '+' : ''}{m.qty}</td><td>{m.opId ? <Link to={`/admin/ops/${m.opId}`} className="font-mono text-xs text-royal-600">{m.opNumber}</Link> : '—'}</td><td className="text-xs">{m.user}</td><td className="max-w-[260px] truncate text-xs text-ink-soft">{m.note}</td></tr>)}</tbody>
          </table>
        </div>
        <Pager {...paged} />
      </Card>
      <Modal open={!!entry} onClose={() => setEntry(null)} title="Entrada de material" subtitle="Gera lançamento (D Estoque · C Fornecedores) e conta a pagar." footer={<><Button variant="outline" onClick={() => setEntry(null)}>Cancelar</Button><Button onClick={() => entry && attempt(() => api.stockEntry(entry.materialId, Number(entry.qty), Number(entry.unitCost.replace(',', '.')), entry.supplier, entry.note), (m) => toast.error('Erro', m)) && (toast.success('Entrada registrada'), setEntry(null))}>Registrar</Button></>}>
        {entry && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Material" className="sm:col-span-2"><Select aria-label="Material da entrada" value={entry.materialId} onChange={(e) => setEntry({ ...entry, materialId: e.target.value })}>{db.materials.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</Select></Field>
            <Field label="Quantidade (folhas)" required><Input type="number" aria-label="Quantidade da entrada" value={entry.qty} onChange={(e) => setEntry({ ...entry, qty: e.target.value })} /></Field>
            <Field label="Custo por folha (R$)" required><Input aria-label="Custo por folha" value={entry.unitCost} onChange={(e) => setEntry({ ...entry, unitCost: e.target.value })} /></Field>
            <Field label="Fornecedor" className="sm:col-span-2"><Input value={entry.supplier} onChange={(e) => setEntry({ ...entry, supplier: e.target.value })} /></Field>
            <Field label="Documento / observação" className="sm:col-span-2"><Input value={entry.note} onChange={(e) => setEntry({ ...entry, note: e.target.value })} placeholder="NF-e nº" /></Field>
          </div>
        )}
      </Modal>
    </div>
  );
}
