import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Download, FileText, Search } from 'lucide-react';
import type { OffsetQuoteStatus } from '../../../types';
import { OFFSET_PERM, useCurrentUser, useStore } from '../../../store/StoreContext';
import { Card, EmptyState, Input, PageHeader, Select, Button } from '../../../components/ui';
import { StatusBadge } from '../../../components/StatusBadge';
import { Pager, usePaged } from '../../../components/admin/AccountingUi';
import { OffsetQuotePanel } from '../../../components/admin/OffsetQuotePanel';
import { downloadCsv } from '../../../lib/csv';
import { currentRev } from '../../../lib/offsetQuote';
import { pv } from '../../../lib/production';
import { fmtDate, money } from '../../../lib/format';

const STATUSES: OffsetQuoteStatus[] = ['Rascunho', 'Enviado', 'Aprovado', 'Recusado', 'Convertido', 'Cancelado'];

/** Orçamentos Offset criados no atendimento (somente backoffice; nunca exibidos na loja). */
export default function OffsetQuotes() {
  const { db, api } = useStore();
  const user = useCurrentUser();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const open = params.get('id');
  const seeCosts = OFFSET_PERM.seeCosts(user.role);

  const list = useMemo(() => {
    const t = q.toLowerCase();
    return db.offsetQuotes.filter((x) => (!status || x.status === status) && (!t || `${x.number} ${x.customerName} ${x.productName} ${x.phone}`.toLowerCase().includes(t)));
  }, [db.offsetQuotes, q, status]);
  const { slice: rows, ...pager } = usePaged(list, 15);
  const totals = useMemo(() => {
    const open = db.offsetQuotes.filter((x) => ['Rascunho', 'Enviado', 'Aprovado'].includes(x.status));
    return { open: open.length, value: open.reduce((a, x) => a + currentRev(x).calc.price, 0), converted: db.offsetQuotes.filter((x) => x.status === 'Convertido').length };
  }, [db.offsetQuotes]);

  const exportCsv = () => {
    const head = ['Número', 'Status', 'Cliente', 'Telefone', 'Produto', 'Quantidade', 'Revisão', 'Preço', ...(seeCosts ? ['Custo', 'Margem %'] : []), 'Validade', 'Pedido', 'Atendente'];
    downloadCsv('orcamentos-offset.csv', [head, ...list.map((x) => {
      const r = currentRev(x);
      const o = db.orders.find((y) => y.id === x.orderId);
      return [x.number, x.status, x.customerName, x.phone, x.productName, r.input.quantity, r.rev, r.calc.price.toFixed(2).replace('.', ','), ...(seeCosts ? [r.calc.cost.toFixed(2).replace('.', ','), String(r.input.marginPct).replace('.', ',')] : []), x.validUntil, o ? pv(o.number) : '', x.attendant];
    })]);
    api.logExport(`Orçamentos Offset (${list.length})`);
  };

  return (
    <div>
      <PageHeader
        title="Orçamentos Offset"
        subtitle={`Criados nas conversas do WhatsApp · ${totals.open} em aberto (${money(totals.value)}) · ${totals.converted} convertidos em pedido`}
        crumbs={[{ label: 'Orçamentos Offset' }]}
        actions={<Button variant="outline" icon={Download} onClick={exportCsv}>Exportar CSV</Button>}
      />
      <Card className="mb-4 flex flex-col gap-2 p-4 sm:flex-row">
        <label className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Número, cliente, produto ou telefone" className="pl-9" aria-label="Buscar orçamento" />
        </label>
        <Select value={status} onChange={(e) => setStatus(e.target.value)} className="sm:w-48" aria-label="Status">
          <option value="">Todos os status</option>
          {STATUSES.map((s) => <option key={s}>{s}</option>)}
        </Select>
      </Card>
      <Card padded={false}>
        {list.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-sm">
              <thead>
                <tr className="border-b border-slate-100 text-left text-[11px] uppercase tracking-wide text-ink-muted [&>th]:px-4 [&>th]:py-2.5">
                  <th>Número</th><th>Cliente</th><th>Produto</th><th className="text-right">Qtd.</th><th>Rev.</th><th className="text-right">Preço</th>{seeCosts && <th className="text-right">Custo · margem</th>}<th>Validade</th><th>Pedido</th><th>Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-50">
                {rows.map((x) => {
                  const r = currentRev(x);
                  const o = db.orders.find((y) => y.id === x.orderId);
                  return (
                    <tr key={x.id} onClick={() => setParams({ id: x.id })} className="cursor-pointer hover:bg-slate-50 [&>td]:px-4 [&>td]:py-3">
                      <td className="font-bold text-royal-700">{x.number}</td>
                      <td className="max-w-[200px] truncate">{x.customerName}</td>
                      <td className="max-w-[200px] truncate">{x.productName}</td>
                      <td className="text-right tabular-nums">{r.input.quantity.toLocaleString('pt-BR')}</td>
                      <td>{r.rev}</td>
                      <td className="text-right font-semibold tabular-nums">{money(r.calc.price)}</td>
                      {seeCosts && <td className="text-right tabular-nums text-ink-soft">{money(r.calc.cost)} · {r.input.marginPct}%</td>}
                      <td>{fmtDate(x.validUntil)}</td>
                      <td>{o ? pv(o.number) : '—'}</td>
                      <td><StatusBadge status={x.status} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState icon={FileText} title="Nenhum orçamento Offset" description="Os orçamentos Offset nascem dentro de uma conversa do WhatsApp (botão “Orçamento Offset”)." />
        )}
      </Card>
      <Pager {...pager} />
      <OffsetQuotePanel quoteId={open} onClose={() => setParams({})} showConversationLink />
    </div>
  );
}
