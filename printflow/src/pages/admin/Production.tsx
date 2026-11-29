import { useState } from 'react';
import { ChevronLeft, ChevronRight, Clock } from 'lucide-react';
import type { ProductionStatus } from '../../types';
import { useStore } from '../../store/StoreContext';
import { Card, IconButton, PageHeader } from '../../components/ui';
import { StatusBadge } from '../../components/StatusBadge';
import { OrderDrawer } from '../../components/admin/OrderDrawer';
import { PRODUCTION_FLOW } from '../../components/OrderTimeline';
import { useToast } from '../../components/Toast';
import { cls, fmtDate, parseDate, today } from '../../lib/format';

const columns: { title: string; statuses: ProductionStatus[]; color: string }[] = [
  { title: 'Pré-impressão', statuses: ['Aguardando arte', 'Arte recebida', 'Arte em análise', 'Aguardando aprovação'], color: 'bg-royal-600' },
  { title: 'Fila de produção', statuses: ['Aprovado para produção'], color: 'bg-sun-400' },
  { title: 'Impressão', statuses: ['Em produção'], color: 'bg-tangerine-500' },
  { title: 'Acabamento', statuses: ['Em acabamento'], color: 'bg-grape-600' },
  { title: 'Expedição', statuses: ['Pronto para retirada', 'Enviado'], color: 'bg-emerald-500' },
];

export default function Production() {
  const { db, api } = useStore();
  const toast = useToast();
  const [open, setOpen] = useState<string | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const active = db.orders.filter((o) => !['Orçamento', 'Aguardando aprovação', 'Cancelado', 'Reembolsado'].includes(o.commercialStatus) && o.productionStatus !== 'Concluído');
  const done = db.orders.filter((o) => o.productionStatus === 'Concluído').length;

  const move = (id: string, dir: 1 | -1) => {
    const o = db.orders.find((x) => x.id === id)!;
    const i = PRODUCTION_FLOW.indexOf(o.productionStatus);
    const next = PRODUCTION_FLOW[Math.min(PRODUCTION_FLOW.length - 1, Math.max(0, i + dir))];
    if (next === o.productionStatus) return;
    api.setProductionStatus(id, next);
    toast.success(`Pedido #${o.number}`, next);
  };

  return (
    <div>
      <PageHeader title="Produção" subtitle={`${active.length} pedidos em andamento · ${done} concluídos. Arraste os cartões ou use as setas.`} crumbs={[{ label: 'Produção' }]} />
      <div className="-mx-4 overflow-x-auto px-4 pb-4 sm:mx-0 sm:px-0">
        <div className="grid min-w-[1100px] grid-cols-5 gap-4">
          {columns.map((col) => {
            const items = active.filter((o) => col.statuses.includes(o.productionStatus));
            return (
              <div
                key={col.title}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (!dragId) return;
                  const o = db.orders.find((x) => x.id === dragId);
                  if (o && !col.statuses.includes(o.productionStatus)) {
                    api.setProductionStatus(dragId, col.statuses[0]);
                    toast.success(`Pedido #${o.number}`, col.statuses[0]);
                  }
                  setDragId(null);
                }}
                className={cls('flex flex-col rounded-2xl bg-slate-100/80 p-3 transition', dragId && 'ring-2 ring-royal-200')}
              >
                <div className="mb-3 flex items-center gap-2 px-1">
                  <span className={cls('h-2.5 w-2.5 rounded-full', col.color)} />
                  <p className="text-sm font-bold">{col.title}</p>
                  <span className="ml-auto rounded-full bg-white px-2 text-xs font-semibold text-ink-soft">{items.length}</span>
                </div>
                <div className="space-y-3">
                  {items.map((o) => {
                    const late = parseDate(o.dueDate) < today();
                    return (
                      <Card key={o.id} className="cursor-grab p-3 active:cursor-grabbing" >
                        <div draggable onDragStart={() => setDragId(o.id)} onDragEnd={() => setDragId(null)} onClick={() => setOpen(o.id)}>
                          <div className="flex items-center justify-between">
                            <span className="text-sm font-extrabold text-royal-700">#{o.number}</span>
                            <span className={cls('flex items-center gap-1 text-[11px] font-semibold', late ? 'text-rose-600' : 'text-ink-muted')}><Clock className="h-3 w-3" /> {fmtDate(o.dueDate)}</span>
                          </div>
                          <p className="mt-1 truncate text-sm font-semibold">{o.customerName}</p>
                          <p className="truncate text-xs text-ink-soft">{o.items.map((i) => i.productName).join(', ')}</p>
                          <div className="mt-2"><StatusBadge status={o.productionStatus} /></div>
                        </div>
                        <div className="mt-2 flex justify-between border-t border-slate-100 pt-2">
                          <IconButton icon={ChevronLeft} label="Etapa anterior" className="h-7 w-7" onClick={() => move(o.id, -1)} />
                          <IconButton icon={ChevronRight} label="Próxima etapa" className="h-7 w-7" onClick={() => move(o.id, 1)} />
                        </div>
                      </Card>
                    );
                  })}
                  {!items.length && <p className="rounded-xl border-2 border-dashed border-slate-200 p-4 text-center text-xs text-ink-muted">Sem pedidos</p>}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <OrderDrawer orderId={open} onClose={() => setOpen(null)} />
    </div>
  );
}
