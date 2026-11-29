import { useState } from 'react';
import { FileText, Plus, Wand2 } from 'lucide-react';
import { useStore } from '../../store/StoreContext';
import { Button, Card, EmptyState, PageHeader, Table, Tooltip } from '../../components/ui';
import { ChannelBadge, StatusBadge } from '../../components/StatusBadge';
import { OrderDrawer } from '../../components/admin/OrderDrawer';
import { QuoteBuilder } from '../../components/admin/QuoteBuilder';
import { useToast } from '../../components/Toast';
import { fmtDate, money } from '../../lib/format';

export default function Quotes() {
  const { db, api } = useStore();
  const toast = useToast();
  const [builder, setBuilder] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const quotes = db.orders.filter((o) => o.commercialStatus === 'Orçamento' || o.commercialStatus === 'Aguardando aprovação');
  const converted = db.orders.filter((o) => o.history.some((h) => h.text === 'Orçamento criado') && !quotes.includes(o));
  const total = quotes.reduce((a, o) => a + o.total, 0);

  return (
    <div>
      <PageHeader title="Orçamentos" subtitle="Propostas em aberto. Ao aprovar, transforme em pedido com um clique." crumbs={[{ label: 'Orçamentos' }]} actions={<Button icon={Plus} onClick={() => setBuilder(true)}>Novo orçamento</Button>} />

      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <Card><p className="text-xs text-ink-muted">Em aberto</p><p className="text-2xl font-extrabold">{quotes.length}</p></Card>
        <Card><p className="text-xs text-ink-muted">Valor em negociação</p><p className="text-2xl font-extrabold text-royal-700">{money(total)}</p></Card>
        <Card><p className="text-xs text-ink-muted">Convertidos em pedido</p><p className="text-2xl font-extrabold text-emerald-600">{converted.length}</p></Card>
      </div>

      <Card>
        <Table
          head={<><th>Nº</th><th>Cliente</th><th>Produto</th><th>Valor</th><th>Canal</th><th>Status</th><th>Criado</th><th className="text-right">Ações</th></>}
          empty={!quotes.length && <EmptyState icon={FileText} title="Nenhum orçamento em aberto" description="Crie um orçamento aqui ou pelo atendimento do WhatsApp." action={<Button icon={Plus} onClick={() => setBuilder(true)}>Novo orçamento</Button>} />}
        >
          {quotes.map((o) => (
            <tr key={o.id} className="cursor-pointer" onClick={() => setOpen(o.id)}>
              <td className="font-bold text-royal-700">#{o.number}</td>
              <td className="font-semibold">{o.customerName}</td>
              <td className="text-ink-soft">{o.items.map((i) => i.productName).join(', ')}<p className="max-w-[260px] truncate text-xs text-ink-muted">{o.items[0]?.summary.join(' · ')}</p></td>
              <td className="font-semibold">{money(o.total)}</td>
              <td><ChannelBadge channel={o.channel} /></td>
              <td><StatusBadge status={o.commercialStatus} /></td>
              <td className="text-ink-soft">{fmtDate(o.createdAt)}</td>
              <td className="text-right" onClick={(e) => e.stopPropagation()}>
                <div className="flex justify-end gap-2">
                  {o.commercialStatus === 'Orçamento' && (
                    <Tooltip label="Marcar como enviado ao cliente">
                      <Button size="sm" variant="outline" onClick={() => { api.setCommercialStatus(o.id, 'Aguardando aprovação'); toast.success('Aguardando aprovação do cliente'); }}>Enviado</Button>
                    </Tooltip>
                  )}
                  <Button size="sm" variant="gradient" icon={Wand2} onClick={() => { api.convertQuote(o.id); toast.success(`Orçamento #${o.number} virou pedido`, 'Conta a receber criada automaticamente.'); }}>Virar pedido</Button>
                </div>
              </td>
            </tr>
          ))}
        </Table>
      </Card>

      <QuoteBuilder open={builder} onClose={() => setBuilder(false)} />
      <OrderDrawer orderId={open} onClose={() => setOpen(null)} />
    </div>
  );
}
