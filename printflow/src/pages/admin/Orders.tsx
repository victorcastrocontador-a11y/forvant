import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowUpDown, Download, FileText, PackageSearch, Search } from 'lucide-react';
import type { CommercialStatus, ProductionStatus } from '../../types';
import { useStore } from '../../store/StoreContext';
import { Button, Card, EmptyState, Input, PageHeader, Select, Table, Tabs } from '../../components/ui';
import { ChannelBadge, StatusBadge } from '../../components/StatusBadge';
import { COMMERCIAL_STATUSES, OrderDrawer } from '../../components/admin/OrderDrawer';
import { PRODUCTION_FLOW } from '../../components/OrderTimeline';
import { useToast } from '../../components/Toast';
import { Pager, usePaged } from '../../components/admin/AccountingUi';
import { addDays, cls, fmtDate, fmtDateTime, money, onlyDigits, paymentLabel, today } from '../../lib/format';

type SortKey = 'date' | 'value';

export default function Orders() {
  const { db } = useStore();
  const toast = useToast();
  const [params] = useSearchParams();
  const [q, setQ] = useState(params.get('q') ?? '');
  const [status, setStatus] = useState<'todos' | CommercialStatus>('todos');
  const [prod, setProd] = useState<'' | ProductionStatus>('');
  const [channel, setChannel] = useState<'' | 'site' | 'whatsapp'>('');
  const [period, setPeriod] = useState('');
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'date', dir: -1 });
  const [open, setOpen] = useState<string | null>(params.get('id'));

  const base = db.orders.filter((o) => o.commercialStatus !== 'Orçamento');

  const list = useMemo(() => {
    const term = q.trim().toLowerCase();
    const digits = onlyDigits(term);
    const from = period ? addDays(today(), -Number(period) + 1).getTime() : 0;
    return base
      .filter((o) => status === 'todos' || o.commercialStatus === status)
      .filter((o) => !prod || o.productionStatus === prod)
      .filter((o) => !channel || o.channel === channel)
      .filter((o) => !from || new Date(o.createdAt).getTime() >= from)
      .filter((o) => !term || String(o.number).includes(term) || `pv-${String(o.number).padStart(6, '0')}`.includes(term) || o.customerName.toLowerCase().includes(term) || (digits.length >= 3 && onlyDigits(o.customerPhone).includes(digits)))
      .sort((a, b) => (sort.key === 'date' ? a.createdAt.localeCompare(b.createdAt) : a.total - b.total) * sort.dir);
  }, [base, q, status, prod, channel, period, sort]);

  const paged = usePaged(list, 12);
  const toggleSort = (key: SortKey) => setSort((s) => ({ key, dir: s.key === key ? ((s.dir * -1) as 1 | -1) : -1 }));
  const counts = (s: CommercialStatus) => base.filter((o) => o.commercialStatus === s).length;

  const exportCsv = () => {
    const rows = [['Numero', 'Cliente', 'Telefone', 'Valor', 'Pagamento', 'Canal', 'Status comercial', 'Status producao', 'Criado em', 'Prazo'], ...list.map((o) => [o.number, o.customerName, o.customerPhone, o.total.toFixed(2), paymentLabel[o.paymentMethod], o.channel, o.commercialStatus, o.productionStatus, fmtDateTime(o.createdAt), fmtDate(o.dueDate)])];
    const blob = new Blob(['﻿' + rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'pedidos-printflow.csv';
    a.click();
    toast.success('Exportação gerada', `${list.length} pedidos exportados em CSV.`);
  };

  return (
    <div>
      <PageHeader title="Pedidos" subtitle="Acompanhe vendas do site e do WhatsApp em um só lugar." crumbs={[{ label: 'Pedidos' }]} actions={<Button variant="outline" icon={Download} onClick={exportCsv}>Exportar CSV</Button>} />

      <div className="mb-4">
        <Tabs
          value={status}
          onChange={setStatus}
          tabs={[{ id: 'todos', label: 'Todos', count: base.length }, ...COMMERCIAL_STATUSES.filter((s) => s !== 'Orçamento').map((s) => ({ id: s, label: s, count: counts(s) }))]}
        />
      </div>

      <Card>
        <div className="mb-4 grid gap-2 md:grid-cols-[minmax(0,1fr)_200px_160px_160px]">
          <label className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por número, cliente ou telefone" className="pl-9" />
          </label>
          <Select value={prod} onChange={(e) => setProd(e.target.value as ProductionStatus)} aria-label="Filtrar por produção">
            <option value="">Toda a produção</option>
            {PRODUCTION_FLOW.map((s) => <option key={s}>{s}</option>)}
          </Select>
          <Select value={channel} onChange={(e) => setChannel(e.target.value as '' | 'site')} aria-label="Canal">
            <option value="">Todos os canais</option>
            <option value="site">Site</option>
            <option value="whatsapp">WhatsApp</option>
          </Select>
          <Select value={period} onChange={(e) => setPeriod(e.target.value)} aria-label="Período">
            <option value="">Todo o período</option>
            <option value="1">Hoje</option>
            <option value="7">Últimos 7 dias</option>
            <option value="15">Últimos 15 dias</option>
            <option value="30">Últimos 30 dias</option>
          </Select>
        </div>

        <Table
          head={
            <>
              <th>Pedido</th>
              <th>Cliente</th>
              <th>Produtos</th>
              <th><button onClick={() => toggleSort('value')} className="flex items-center gap-1 uppercase">Valor <ArrowUpDown className={cls('h-3 w-3', sort.key === 'value' && 'text-royal-600')} /></button></th>
              <th>Pagamento</th>
              <th>Canal</th>
              <th>Comercial</th>
              <th>Produção</th>
              <th><button onClick={() => toggleSort('date')} className="flex items-center gap-1 uppercase">Criado <ArrowUpDown className={cls('h-3 w-3', sort.key === 'date' && 'text-royal-600')} /></button></th>
              <th>Prazo</th>
              <th>Arq.</th>
            </>
          }
          empty={!list.length && <EmptyState icon={PackageSearch} title="Nenhum pedido encontrado" description="Ajuste a busca ou os filtros." />}
        >
          {paged.slice.map((o) => (
            <tr key={o.id} onClick={() => setOpen(o.id)} className="cursor-pointer">
              <td className="font-bold text-royal-700">#{o.number}</td>
              <td><p className="max-w-[160px] truncate font-semibold">{o.customerName}</p><p className="text-xs text-ink-muted">{o.customerPhone}</p></td>
              <td className="max-w-[180px] truncate text-ink-soft">{o.items.map((i) => i.productName).join(', ')}</td>
              <td className="font-semibold">{money(o.total)}</td>
              <td className="text-ink-soft">{paymentLabel[o.paymentMethod]}</td>
              <td><ChannelBadge channel={o.channel} /></td>
              <td><StatusBadge status={o.commercialStatus} /></td>
              <td><StatusBadge status={o.productionStatus} /></td>
              <td className="whitespace-nowrap text-ink-soft">{fmtDate(o.createdAt)}</td>
              <td className="whitespace-nowrap text-ink-soft">{fmtDate(o.dueDate)}</td>
              <td>{o.files.length ? <span className="flex items-center gap-1 text-xs text-ink-soft"><FileText className="h-3.5 w-3.5" />{o.files.length}</span> : <span className="text-xs text-ink-muted">—</span>}</td>
            </tr>
          ))}
        </Table>
        <Pager {...paged} />
        <p className="mt-2 text-xs text-ink-muted">{list.length} pedido(s) · total {money(list.reduce((a, o) => a + o.total, 0))} · clique em uma linha para ver detalhes e alterar status</p>
      </Card>

      <OrderDrawer orderId={open} onClose={() => setOpen(null)} />
    </div>
  );
}
