import { useEffect, useMemo, useState } from 'react';
import { Calculator, Save } from 'lucide-react';
import type { OffsetQuote, OffsetQuoteInput } from '../../types';
import { attempt, OFFSET_PERM, useCurrentUser, useStore } from '../../store/StoreContext';
import { Button, Field, Input, Modal, Select, Textarea } from '../ui';
import { useToast } from '../Toast';
import { FINISHINGS } from './OpCreateModal';
import { calcQuote, currentRev, defaultQuoteInput, isForAttendance, isOffset, validateQuote } from '../../lib/offsetQuote';
import { cls, money } from '../../lib/format';

const FIELD_OF: Partial<Record<keyof OffsetQuoteInput, string>> = { sheetW: 'format', sheetH: 'format', openW: 'format', openH: 'format', colorsFront: 'colors', colorsBack: 'colors' };

/**
 * Orçamento Offset dentro da conversa (seção 25.3): dados técnicos, memória de cálculo,
 * margem e preço final. Revisar um orçamento já enviado cria nova revisão (com motivo).
 */
export function OffsetQuoteModal({ open, onClose, conversationId, quote, onSaved }: { open: boolean; onClose: () => void; conversationId: string; quote?: OffsetQuote; onSaved?: (q: OffsetQuote) => void }) {
  const { db, api } = useStore();
  const user = useCurrentUser();
  const toast = useToast();
  const products = db.products.filter((p) => isOffset(p) && isForAttendance(p));
  const [f, setF] = useState<OffsetQuoteInput | null>(null);
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setF(quote ? structuredClone(currentRev(quote).input) : products[0] ? defaultQuoteInput(db, products[0]) : null);
    setReason('');
    setErrors({});
  }, [open, quote?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const calc = useMemo(() => (f ? calcQuote(db, f) : null), [db, f]);
  if (!open) return null;
  if (!f) return <Modal open={open} onClose={onClose} title="Orçamento Offset"><p className="text-sm text-ink-soft">Nenhum produto Offset ativo para o atendimento. Cadastre em Produtos (canal WhatsApp interno, tipo Offset).</p></Modal>;
  const seeCosts = OFFSET_PERM.seeCosts(user.role);
  const num = (v: string) => (v === '' ? NaN : Number(v.replace(',', '.')));
  const set = <K extends keyof OffsetQuoteInput>(k: K, v: OffsetQuoteInput[K]) => {
    setF({ ...f, [k]: v });
    const key = FIELD_OF[k] ?? (k as string);
    // Montagem e formato são validados juntos ("não cabe na folha").
    const keys = k === 'impositions' || key === 'format' ? [key, 'format', 'impositions'] : [key];
    if (keys.some((x) => errors[x])) setErrors((e) => ({ ...e, ...Object.fromEntries(keys.map((x) => [x, ''])) }));
  };
  const pickProduct = (id: string) => {
    const p = db.products.find((x) => x.id === id);
    if (p) setF({ ...defaultQuoteInput(db, p), quantity: f.quantity, marginPct: f.marginPct });
    setErrors({});
  };
  const v = (n: number) => (Number.isNaN(n) || n === 0 ? '' : String(n));
  const err = (k: string) => errors[k];

  const save = () => {
    const errs = validateQuote(db, f, { canBelowMin: OFFSET_PERM.belowMinMargin(user.role) });
    if (quote && !reason.trim()) errs.push({ field: 'reason', message: 'Informe o motivo da revisão.' });
    if (errs.length) {
      const map: Record<string, string> = {};
      errs.forEach((e) => (map[e.field] = map[e.field] ? `${map[e.field]} ${e.message}` : e.message));
      setErrors(map);
      return toast.error('Revise os campos destacados', errs[0].message);
    }
    setBusy(true);
    setTimeout(() => {
      let saved: OffsetQuote | null = null;
      const ok = attempt(() => (saved = api.saveOffsetQuote(conversationId, f, { quoteId: quote?.id, reason })), (m) => toast.error('Não foi possível salvar o orçamento', m));
      setBusy(false);
      if (ok && saved) {
        toast.success(quote ? `Revisão salva — ${(saved as OffsetQuote).number}` : `Rascunho salvo — ${(saved as OffsetQuote).number}`, 'Envie o resumo ao cliente quando estiver pronto.');
        onClose();
        onSaved?.(saved);
      }
    }, 300);
  };

  const row = (l: string, val: string, strong = false) => (
    <div className="flex justify-between gap-2"><dt>{l}</dt><dd className={cls('tabular-nums', strong && 'font-bold')}>{val}</dd></div>
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title={quote ? `Revisar ${quote.number}` : 'Orçamento Offset'}
      subtitle="Uso interno do atendimento. O cliente recebe só o resumo pelo WhatsApp."
      footer={<><Button variant="outline" onClick={onClose}>Cancelar</Button><Button icon={Save} loading={busy} onClick={save}>{quote ? 'Salvar nova revisão' : 'Salvar rascunho'}</Button></>}
    >
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_290px]">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Produto técnico" required error={err('productId')} className="sm:col-span-2">
            <Select value={f.productId} onChange={(e) => pickProduct(e.target.value)} aria-label="Produto técnico">
              {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
          </Field>
          <Field label="Quantidade (un)" required error={err('quantity')}><Input type="number" aria-label="Quantidade" value={Number.isNaN(f.quantity) ? '' : f.quantity} onChange={(e) => set('quantity', num(e.target.value))} invalid={!!err('quantity')} /></Field>
          <Field label="Material e gramatura" required error={err('materialId') || err('grammage')}>
            <Select value={f.materialId} onChange={(e) => set('materialId', e.target.value)} aria-label="Material">
              <option value="">Selecione…</option>
              {db.materials.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </Select>
          </Field>
          <Field group label="Formato: folha e produto (cm)" required error={err('format')} className="sm:col-span-2">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Input type="text" inputMode="decimal" placeholder="Larg. folha" aria-label="Largura da folha" value={v(f.sheetW)} onChange={(e) => set('sheetW', num(e.target.value))} invalid={!!err('format')} />
              <Input type="text" inputMode="decimal" placeholder="Alt. folha" aria-label="Altura da folha" value={v(f.sheetH)} onChange={(e) => set('sheetH', num(e.target.value))} invalid={!!err('format')} />
              <Input type="text" inputMode="decimal" placeholder="Larg. produto" aria-label="Largura do produto" value={v(f.openW)} onChange={(e) => set('openW', num(e.target.value))} invalid={!!err('format')} />
              <Input type="text" inputMode="decimal" placeholder="Alt. produto" aria-label="Altura do produto" value={v(f.openH)} onChange={(e) => set('openH', num(e.target.value))} invalid={!!err('format')} />
            </div>
          </Field>
          <Field group label="Cores (frente x verso)" required error={err('colors')}>
            <div className="grid grid-cols-2 gap-2">
              <Input type="number" aria-label="Cores frente" value={Number.isNaN(f.colorsFront) ? '' : f.colorsFront} onChange={(e) => set('colorsFront', num(e.target.value))} invalid={!!err('colors')} />
              <Input type="number" aria-label="Cores verso" value={Number.isNaN(f.colorsBack) ? '' : f.colorsBack} onChange={(e) => set('colorsBack', num(e.target.value))} invalid={!!err('colors')} />
            </div>
          </Field>
          <Field label="Montagem (peças/folha)" required error={err('impositions')}><Input type="number" aria-label="Montagem" value={Number.isNaN(f.impositions) ? '' : f.impositions} onChange={(e) => set('impositions', num(e.target.value))} invalid={!!err('impositions')} /></Field>
          <Field label="Máquina" required error={err('machineId')}>
            <Select value={f.machineId} onChange={(e) => set('machineId', e.target.value)} aria-label="Máquina">
              <option value="">Selecione…</option>
              {db.machines.filter((m) => m.active).map((m) => <option key={m.id} value={m.id}>{m.name} (até {m.maxW} x {m.maxH} cm, {m.maxColors} cores)</option>)}
            </Select>
          </Field>
          <Field label="Prazo de produção (dias úteis)" required error={err('productionDays')}><Input type="number" aria-label="Prazo de produção" value={Number.isNaN(f.productionDays) ? '' : f.productionDays} onChange={(e) => set('productionDays', num(e.target.value))} invalid={!!err('productionDays')} /></Field>
          <Field group label="Acabamentos" error={err('finishing')} className="sm:col-span-2" hint={db.products.find((p) => p.id === f.productId)?.offset?.finishing.length ? 'Obrigatório para este produto' : 'Opcional'}>
            <div className="flex flex-wrap gap-2">
              {FINISHINGS.map((x) => {
                const on = f.finishing.includes(x);
                return <button type="button" key={x} aria-pressed={on} onClick={() => set('finishing', on ? f.finishing.filter((y) => y !== x) : [...f.finishing, x])} className={cls('rounded-full px-3 py-1 text-xs font-semibold ring-1', on ? 'bg-royal-600 text-white ring-royal-600' : 'text-ink-soft ring-slate-200')}>{x}</button>;
              })}
            </div>
          </Field>
          <Field label="Margem (%)" required error={err('marginPct')} hint={`Padrão ${db.opConfig.defaultMarginPct}% · mínimo ${db.opConfig.minMarginPct}%${OFFSET_PERM.belowMinMargin(user.role) ? ' (você pode reduzir com justificativa nas observações)' : ''}`}>
            <Input type="text" inputMode="decimal" aria-label="Margem" value={Number.isNaN(f.marginPct) ? '' : f.marginPct} onChange={(e) => set('marginPct', num(e.target.value))} invalid={!!err('marginPct')} />
          </Field>
          <Field label="Observações internas"><Input value={f.notes} onChange={(e) => set('notes', e.target.value)} aria-label="Observações internas" /></Field>
          {quote && (
            <Field label="Motivo da revisão" required error={err('reason')} className="sm:col-span-2">
              <Textarea className="min-h-[60px]" aria-label="Motivo da revisão" value={reason} onChange={(e) => { setReason(e.target.value); if (errors.reason) setErrors((x) => ({ ...x, reason: '' })); }} placeholder="Ex.: cliente pediu 20.000 unidades" />
            </Field>
          )}
        </div>
        <aside className="space-y-3 lg:sticky lg:top-0 lg:self-start">
          <div className="rounded-2xl bg-slate-50 p-4" aria-label="Memória de cálculo">
            <p className="mb-2 flex items-center gap-2 text-sm font-bold"><Calculator className="h-4 w-4" /> Memória de cálculo</p>
            {calc && (
              <dl className="space-y-1 text-sm">
                {row('Tiragem (folhas)', calc.sheets.toLocaleString('pt-BR'), true)}
                {row('Acerto / perda', `+${calc.spoilageSheets}`)}
                {row('Chapas', String(calc.plates), true)}
                {row('Horas de máquina', calc.hours.toLocaleString('pt-BR'))}
                {seeCosts && (
                  <>
                    <div className="my-2 border-t border-dashed border-slate-200" />
                    {row('Material', money(calc.material))}
                    {row('Chapas', money(calc.platesCost))}
                    {row('Máquina', money(calc.machine))}
                    {row('Acabamento', money(calc.finishing))}
                    {row('Custo estimado', money(calc.cost), true)}
                    {row(`Margem (${f.marginPct || 0}%)`, money(calc.marginValue))}
                  </>
                )}
                <div className="my-2 border-t border-dashed border-slate-200" />
                <div className="flex justify-between"><dt className="font-bold">Preço final</dt><dd className="text-lg font-extrabold text-royal-700 tabular-nums" data-testid="offset-price">{money(calc.price)}</dd></div>
                {row('Unitário', `R$ ${calc.unitPrice.toLocaleString('pt-BR', { minimumFractionDigits: 4, maximumFractionDigits: 4 })}`)}
              </dl>
            )}
            {!seeCosts && <p className="mt-2 text-[11px] text-ink-muted">Custos detalhados ficam com o Orçamentista e o Financeiro.</p>}
          </div>
          {quote && <p className="rounded-2xl border border-slate-100 p-3 text-xs text-ink-soft">Revisão atual: <b>{currentRev(quote).rev}</b> · {money(currentRev(quote).calc.price)}. Salvar cria a revisão {currentRev(quote).rev + 1} e pede novo envio e aprovação.</p>}
        </aside>
      </div>
    </Modal>
  );
}
