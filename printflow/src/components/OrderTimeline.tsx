import { Check } from 'lucide-react';
import type { Order, ProductionStatus } from '../types';
import { cls, fmtDateTime } from '../lib/format';

export const PRODUCTION_FLOW: ProductionStatus[] = [
  'Aguardando arte',
  'Arte recebida',
  'Arte em análise',
  'Aguardando aprovação',
  'Aprovado para produção',
  'Em produção',
  'Em acabamento',
  'Pronto para retirada',
  'Enviado',
  'Concluído',
];

/** Etapas simplificadas para o cliente. */
const CUSTOMER_STEPS: { label: string; reached: ProductionStatus }[] = [
  { label: 'Pedido recebido', reached: 'Aguardando arte' },
  { label: 'Arte recebida', reached: 'Arte recebida' },
  { label: 'Arte aprovada', reached: 'Aprovado para produção' },
  { label: 'Em produção', reached: 'Em produção' },
  { label: 'Pronto / enviado', reached: 'Pronto para retirada' },
  { label: 'Concluído', reached: 'Concluído' },
];

export function OrderProgress({ order }: { order: Order }) {
  const idx = PRODUCTION_FLOW.indexOf(order.productionStatus);
  const cancelled = order.commercialStatus === 'Cancelado' || order.commercialStatus === 'Reembolsado';
  return (
    <ol className="grid grid-cols-3 gap-y-4 sm:grid-cols-6">
      {CUSTOMER_STEPS.map((s, i) => {
        const done = !cancelled && idx >= PRODUCTION_FLOW.indexOf(s.reached);
        const nextDone = i < CUSTOMER_STEPS.length - 1 && !cancelled && idx >= PRODUCTION_FLOW.indexOf(CUSTOMER_STEPS[i + 1].reached);
        return (
          <li key={s.label} className="relative flex flex-col items-center text-center">
            {i < CUSTOMER_STEPS.length - 1 && <span className={cls('absolute left-1/2 top-4 hidden h-0.5 w-full sm:block', nextDone ? 'bg-emerald-500' : 'bg-slate-200')} />}
            <span className={cls('relative z-10 flex h-8 w-8 items-center justify-center rounded-full text-xs font-bold', done ? 'bg-emerald-500 text-white' : 'bg-slate-200 text-ink-muted')}>
              {done ? <Check className="h-4 w-4" /> : i + 1}
            </span>
            <span className={cls('mt-2 text-[11px] font-semibold', done ? 'text-ink' : 'text-ink-muted')}>{s.label}</span>
          </li>
        );
      })}
    </ol>
  );
}

export function HistoryList({ order }: { order: Order }) {
  return (
    <ol className="relative space-y-4 border-l-2 border-slate-100 pl-5">
      {[...order.history].reverse().map((h, i) => (
        <li key={i} className="relative">
          <span className={cls('absolute -left-[27px] top-1 h-3 w-3 rounded-full ring-4 ring-white', i === 0 ? 'bg-royal-600' : 'bg-slate-300')} />
          <p className="text-sm text-ink">{h.text}</p>
          <p className="text-[11px] text-ink-muted">
            {fmtDateTime(h.at)} · {h.by}
          </p>
        </li>
      ))}
    </ol>
  );
}
