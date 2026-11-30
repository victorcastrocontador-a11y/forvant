import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlarmClock, Ban, Database, Download, Factory, Plus, Search, Trash2 } from 'lucide-react';
import type { OpStatus } from '../../../types';
import { attempt, OP_PERM, useCurrentUser, useStore } from '../../../store/StoreContext';
import { Button, Card, EmptyState, Input, PageHeader, Select, Toggle } from '../../../components/ui';
import { Pager, usePaged } from '../../../components/admin/AccountingUi';
import { OpCreateModal } from '../../../components/admin/OpCreateModal';
import { useToast } from '../../../components/Toast';
import { downloadCsv } from '../../../lib/csv';
import { isLate, OP_FLOW, OP_STATUS_STYLE, pv, STATUS_LABEL } from '../../../lib/production';
import { cls, fmtDate } from '../../../lib/format';

export function OpStatusBadge({ s }: { s: OpStatus }) {
  return <span className={cls('inline-flex whitespace-nowrap rounded-md px-2 py-0.5 text-[11px] font-semibold', OP_STATUS_STYLE[s])}>{STATUS_LABEL(s)}</span>;
}

export default function OpList() {
  const { db, api } = useStore();
  const user = useCurrentUser();
  const toast = useToast();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [machine, setMachine] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [lateOnly, setLateOnly] = useState(false);
  const [showSim, setShowSim] = useState(true);
  const [create, setCreate] = useState(false);

  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return db.productionOrders
      .filter((o) => showSim || !o.simulated)
      .filter((o) => !t || `${o.number} ${pv(o.orderNumber)} ${o.customerName} ${o.productName}`.toLowerCase().includes(t))
      .filter((o) => !status || o.status === status)
      .filter((o) => !machine || o.machineId === machine)
      .filter((o) => (!from || o.dueDate >= from) && (!to || o.dueDate <= to))
      .filter((o) => !lateOnly || isLate(o))
      .sort((a, b) => b.number.localeCompare(a.number));
  }, [db.productionOrders, q, status, machine, from, to, lateOnly, showSim]);
  const paged = usePaged(list, 15);
  const active = db.productionOrders.filter((o) => !['Concluída', 'Cancelada'].includes(o.status) && !o.simulated);

  const exportCsv = () => {
    downloadCsv('ordens-de-producao.csv', [['OP', 'Pedido', 'Cliente', 'Produto', 'Quantidade', 'Prazo', 'Máquina', 'Status', 'Atrasada', 'Tiragem', 'Chapas'], ...list.map((o) => [o.number, pv(o.orderNumber), o.customerName, o.productName, o.quantity, fmtDate(o.dueDate), db.machines.find((m) => m.id === o.machineId)?.name ?? '', o.status, isLate(o) ? 'sim' : 'não', o.sheets, o.plates])]);
    api.logExport(`Lista de OPs (${list.length})`);
    toast.success('Lista exportada', `${list.length} OPs.`);
  };

  return (
    <div>
      <PageHeader
        title="Ordens de produção offset"
        subtitle="Da liberação à conclusão, com apontamentos, perdas, custos e documento versionado."
        crumbs={[{ label: 'Produção' }, { label: 'Ordens de produção' }]}
        actions={
          <>
            <Button variant="outline" icon={Download} onClick={exportCsv}>Exportar</Button>
            {OP_PERM.create(user.role) && <Button icon={Plus} onClick={() => setCreate(true)}>Nova OP</Button>}
          </>
        }
      />
      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card><p className="text-xs text-ink-muted">OPs ativas</p><p className="text-2xl font-extrabold">{active.length}</p></Card>
        <Card className="cursor-pointer" ><button className="w-full text-left" onClick={() => setLateOnly(true)}><p className="flex items-center gap-1 text-xs text-ink-muted"><AlarmClock className="h-3.5 w-3.5" /> Atrasadas</p><p className="text-2xl font-extrabold text-rose-600">{active.filter(isLate).length}</p></button></Card>
        <Card><p className="flex items-center gap-1 text-xs text-ink-muted"><Ban className="h-3.5 w-3.5" /> Bloqueadas</p><p className="text-2xl font-extrabold text-rose-600">{active.filter((o) => o.status === 'Bloqueada').length}</p></Card>
        <Card><p className="text-xs text-ink-muted">Em impressão / acabamento</p><p className="text-2xl font-extrabold text-tangerine-600">{active.filter((o) => ['Impressão', 'Acabamento'].includes(o.status)).length}</p></Card>
      </div>
      <Card>
        <div className="mb-4 grid gap-2 md:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_200px_170px_auto]">
          <label className="relative"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" /><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Número da OP, PV, cliente ou produto" className="pl-9" aria-label="Buscar OP" /></label>
          <Select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filtrar por status"><option value="">Todos os status</option>{[...OP_FLOW, 'Bloqueada', 'Cancelada'].map((s) => <option key={s}>{s}</option>)}</Select>
          <Select value={machine} onChange={(e) => setMachine(e.target.value)} aria-label="Filtrar por máquina"><option value="">Todas as máquinas</option>{db.machines.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</Select>
          <div className="flex items-center gap-2">
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="Prazo a partir de" className="h-10 rounded-xl border border-slate-200 px-2 text-sm" />
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label="Prazo até" className="h-10 rounded-xl border border-slate-200 px-2 text-sm" />
          </div>
        </div>
        <div className="mb-4 flex flex-wrap items-center gap-4">
          <Toggle checked={lateOnly} onChange={setLateOnly} label="Só atrasadas" />
          <Toggle checked={showSim} onChange={setShowSim} label="Incluir massa de teste" />
          {user.role === 'admin' && (
            <div className="ml-auto flex gap-2">
              <Button size="sm" variant="ghost" icon={Database} onClick={() => attempt(() => api.generateOpMass(200), (m) => toast.error('Erro', m)) && toast.success('200 OPs simuladas geradas')}>Gerar massa (200)</Button>
              {db.productionOrders.some((o) => o.simulated) && <Button size="sm" variant="ghost" icon={Trash2} onClick={() => { api.clearOpMass(); toast.success('Massa removida'); }}>Remover massa</Button>}
            </div>
          )}
        </div>
        <div className="-mx-5 overflow-x-auto">
          <table className="w-full min-w-[920px] text-sm">
            <thead><tr className="border-b border-slate-100 text-left text-[11px] uppercase tracking-wide text-ink-muted [&>th]:px-5 [&>th]:py-2"><th>OP</th><th>Pedido</th><th>Cliente / produto</th><th className="text-right">Qtd.</th><th>Prazo</th><th>Máquina</th><th>Status</th></tr></thead>
            <tbody className="divide-y divide-slate-50">
              {paged.slice.map((o) => (
                <tr key={o.id} onClick={() => navigate(`/admin/ops/${o.id}`)} className="cursor-pointer hover:bg-slate-50 [&>td]:px-5 [&>td]:py-2.5">
                  <td className="font-mono font-bold text-royal-700">{o.number}{o.simulated && <span className="ml-1 rounded bg-slate-100 px-1 text-[9px] font-semibold text-ink-muted">SIM</span>}</td>
                  <td className="font-mono text-xs">{pv(o.orderNumber)}</td>
                  <td><p className="max-w-[260px] truncate font-semibold">{o.customerName}</p><p className="max-w-[260px] truncate text-xs text-ink-muted">{o.productName}</p></td>
                  <td className="text-right tabular-nums">{o.quantity.toLocaleString('pt-BR')}</td>
                  <td className={cls('whitespace-nowrap', isLate(o) ? 'font-semibold text-rose-600' : 'text-ink-soft')}>{fmtDate(o.dueDate)}{isLate(o) && ' · atrasada'}</td>
                  <td className="text-ink-soft">{db.machines.find((m) => m.id === o.machineId)?.name ?? '—'}</td>
                  <td><OpStatusBadge s={o.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          {!list.length && <EmptyState icon={Factory} title="Nenhuma OP no filtro" />}
        </div>
        <Pager {...paged} />
      </Card>
      <OpCreateModal open={create} onClose={() => setCreate(false)} onCreated={(id) => navigate(`/admin/ops/${id}`)} />
    </div>
  );
}
