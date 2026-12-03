import { useEffect, useMemo, useState } from 'react';
import { Calculator, Factory } from 'lucide-react';
import { attempt, useStore } from '../../store/StoreContext';
import { Button, Field, Input, Modal, Select, Textarea } from '../ui';
import { useToast } from '../Toast';
import { buildOp, calcOffset, defaultsFor, FIELD_LABEL, pv, validateOp, type NewOpInput } from '../../lib/production';
import { cls } from '../../lib/format';

export const FINISHINGS = ['Corte e vinco', 'Corte reto', 'Laminação', 'Verniz UV', 'Dobra', 'Colagem'];

/** OP-001/OP-003: gera a OP a partir de pedido aprovado, com validação por campo e sem perder o que foi digitado. */
export function OpCreateModal({ open, onClose, orderId, onCreated }: { open: boolean; onClose: () => void; orderId?: string; onCreated?: (id: string) => void }) {
  const { db, api } = useStore();
  const toast = useToast();
  const eligible = db.orders.filter((o) => !['Orçamento', 'Aguardando aprovação', 'Cancelado', 'Reembolsado'].includes(o.commercialStatus));
  const [f, setF] = useState<NewOpInput | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [reqId, setReqId] = useState('');
  const [artMode, setArtMode] = useState<'arquivo' | 'pendente'>('arquivo');

  useEffect(() => {
    if (!open) return;
    const o = db.orders.find((x) => x.id === orderId);
    setF(o ? defaultsFor(db, o) : { ...emptyInput(), orderId: '' });
    setErrors({});
    setReqId(`req-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`);
    setArtMode(o?.items[0]?.artFileName ? 'arquivo' : 'pendente');
  }, [open, orderId]); // eslint-disable-line react-hooks/exhaustive-deps

  const order = db.orders.find((o) => o.id === f?.orderId);
  const product = db.products.find((p) => p.id === order?.items.find((i) => i.id === f?.itemId)?.productId);
  const spec = product?.offset;
  const calc = useMemo(() => (f ? calcOffset({ quantity: f.quantity, impositions: f.impositions, colorsFront: f.colorsFront, colorsBack: f.colorsBack, spoilagePct: spec?.spoilagePct ?? 3, setupSheetsPerPlate: spec?.setupSheetsPerPlate ?? 10 }) : null), [f, spec]);
  if (!f) return null;
  const fieldOf: Partial<Record<keyof NewOpInput, string>> = { sheetW: 'format', sheetH: 'format', openW: 'format', openH: 'format', colorsFront: 'colors', colorsBack: 'colors', artFile: 'art', pendingJustification: 'art', materialId: 'materialId' };
  const set = <K extends keyof NewOpInput>(k: K, v: NewOpInput[K]) => {
    setF({ ...f, [k]: v });
    const key = fieldOf[k] ?? (k as string);
    if (errors[key]) setErrors((e) => ({ ...e, [key]: '' }));
  };
  const num = (v: string) => (v === '' ? NaN : Number(v.replace(',', '.')));

  const pickOrder = (id: string) => {
    const o = db.orders.find((x) => x.id === id);
    setF(o ? defaultsFor(db, o) : { ...f, orderId: '' });
    setErrors({});
  };

  const submit = () => {
    const input: NewOpInput = { ...f, artFile: artMode === 'arquivo' ? f.artFile : undefined, pendingJustification: artMode === 'pendente' ? f.pendingJustification : undefined };
    const preview = buildOp(db, input, '', 'Pedido');
    const errs = validateOp(db, preview);
    if (errs.length) {
      const map: Record<string, string> = {};
      errs.forEach((e) => (map[e.field] = map[e.field] ? `${map[e.field]} ${e.message}` : e.message));
      setErrors(map);
      return toast.error('Revise os campos destacados', [...new Set(errs.map((e) => FIELD_LABEL[e.field] ?? e.field))].join(', '));
    }
    setBusy(true);
    setTimeout(() => {
      let id = '';
      const ok = attempt(() => (id = api.createOp(input, reqId).id), (m) => toast.error('Não foi possível gerar a OP', m));
      setBusy(false);
      if (ok) {
        const op = db.productionOrders.find((x) => x.id === id);
        toast.success('OP gerada', op?.number ?? '');
        onClose();
        onCreated?.(id);
      }
    }, 350);
  };

  const err = (k: string) => errors[k];
  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title="Gerar ordem de produção offset"
      subtitle="Dados comerciais vêm do pedido; os técnicos, da regra do produto. Confira e ajuste."
      footer={<><Button variant="outline" onClick={onClose}>Cancelar</Button><Button icon={Factory} loading={busy} onClick={submit}>Gerar OP</Button></>}
    >
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_280px]">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Pedido" required error={err('orderId')} className="sm:col-span-2">
            <Select value={f.orderId} onChange={(e) => pickOrder(e.target.value)} aria-label="Pedido">
              <option value="">Selecione um pedido aprovado…</option>
              {eligible.map((o) => <option key={o.id} value={o.id}>{pv(o.number)} — {o.customerName} — {o.items.map((i) => i.productName).join(', ')}</option>)}
            </Select>
          </Field>
          <Field label="Cliente" hint="Preenchido pelo pedido" error={err('customerName')}><Input value={order?.customerName ?? ''} disabled /></Field>
          <Field label="Produto" error={err('productName')}>
            <Select value={f.itemId} onChange={(e) => set('itemId', e.target.value)} disabled={!order} aria-label="Produto">{order?.items.map((i) => <option key={i.id} value={i.id}>{i.productName}</option>)}</Select>
          </Field>
          <Field label="Quantidade (un)" required error={err('quantity')}><Input type="number" value={Number.isNaN(f.quantity) ? '' : f.quantity} onChange={(e) => set('quantity', num(e.target.value))} invalid={!!err('quantity')} aria-label="Quantidade" /></Field>
          <Field label="Prazo" required error={err('dueDate')}><Input type="date" value={f.dueDate} onChange={(e) => set('dueDate', e.target.value)} invalid={!!err('dueDate')} aria-label="Prazo" /></Field>
          <Field label="Material" required error={err('materialId') ?? err('grammage')}>
            <Select value={f.materialId} onChange={(e) => set('materialId', e.target.value)} aria-label="Material">
              <option value="">Selecione…</option>
              {db.materials.map((m) => <option key={m.id} value={m.id}>{m.name} — estoque {m.stock} fl</option>)}
            </Select>
          </Field>
          <Field label="Gramatura" hint="Definida pelo material"><Input value={db.materials.find((m) => m.id === f.materialId)?.grammage ? `${db.materials.find((m) => m.id === f.materialId)!.grammage} g/m²` : ''} disabled /></Field>
          <Field group label="Formato da folha (cm)" required error={err('format')} className="sm:col-span-2">
            <div className="grid grid-cols-4 gap-2">
              <Input type="text" inputMode="decimal" placeholder="Larg. folha" aria-label="Largura da folha" value={Number.isNaN(f.sheetW) || !f.sheetW ? '' : f.sheetW} onChange={(e) => set('sheetW', num(e.target.value))} invalid={!!err('format')} />
              <Input type="text" inputMode="decimal" placeholder="Alt. folha" aria-label="Altura da folha" value={Number.isNaN(f.sheetH) || !f.sheetH ? '' : f.sheetH} onChange={(e) => set('sheetH', num(e.target.value))} invalid={!!err('format')} />
              <Input type="text" inputMode="decimal" placeholder="Larg. produto" aria-label="Largura do produto" value={Number.isNaN(f.openW) || !f.openW ? '' : f.openW} onChange={(e) => set('openW', num(e.target.value))} invalid={!!err('format')} />
              <Input type="text" inputMode="decimal" placeholder="Alt. produto" aria-label="Altura do produto" value={Number.isNaN(f.openH) || !f.openH ? '' : f.openH} onChange={(e) => set('openH', num(e.target.value))} invalid={!!err('format')} />
            </div>
          </Field>
          <Field group label="Cores (frente x verso)" required error={err('colors')}>
            <div className="grid grid-cols-2 gap-2">
              <Input type="number" aria-label="Cores frente" value={Number.isNaN(f.colorsFront) ? '' : f.colorsFront} onChange={(e) => set('colorsFront', num(e.target.value))} invalid={!!err('colors')} />
              <Input type="number" aria-label="Cores verso" value={Number.isNaN(f.colorsBack) ? '' : f.colorsBack} onChange={(e) => set('colorsBack', num(e.target.value))} invalid={!!err('colors')} />
            </div>
          </Field>
          <Field label="Montagem (peças/folha)" error={err('impositions')}><Input type="number" aria-label="Montagem" value={Number.isNaN(f.impositions) ? '' : f.impositions} onChange={(e) => { const v = num(e.target.value); setF({ ...f, impositions: v, sheets: v > 0 && f.quantity > 0 ? Math.ceil(f.quantity / v) : f.sheets }); }} /></Field>
          <Field label="Tiragem (folhas)" required error={err('sheets')} hint={calc?.sheets ? `Sugerido pela regra: ${calc.sheets}` : undefined}><Input type="number" aria-label="Tiragem" value={Number.isNaN(f.sheets) ? '' : f.sheets} onChange={(e) => set('sheets', num(e.target.value))} invalid={!!err('sheets')} /></Field>
          <Field label="Máquina" hint="Exigida no início da impressão">
            <Select value={f.machineId ?? ''} onChange={(e) => set('machineId', e.target.value || undefined)} aria-label="Máquina"><option value="">Definir depois</option>{db.machines.filter((m) => m.active).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</Select>
          </Field>
          <Field label="Setor responsável" required error={err('sector')}>
            <Select value={f.sector} onChange={(e) => set('sector', e.target.value)} aria-label="Setor"><option value="">Selecione…</option>{['Impressão offset', 'Pré-impressão', 'Acabamento'].map((x) => <option key={x}>{x}</option>)}</Select>
          </Field>
          <Field group label="Acabamento" required={!!spec?.finishing.length} error={err('finishing')} className="sm:col-span-2" hint={spec?.finishing.length ? 'Obrigatório para este produto' : 'Opcional'}>
            <div className="flex flex-wrap gap-2">
              {FINISHINGS.map((x) => {
                const on = f.finishing.includes(x);
                return <button type="button" key={x} aria-pressed={on} onClick={() => set('finishing', on ? f.finishing.filter((y) => y !== x) : [...f.finishing, x])} className={cls('rounded-full px-3 py-1 text-xs font-semibold ring-1', on ? 'bg-royal-600 text-white ring-royal-600' : 'text-ink-soft ring-slate-200')}>{x}</button>;
              })}
            </div>
          </Field>
          {f.finishing.some((x) => /vinco/i.test(x)) && <Field label="Faca / molde" hint="Exigida para liberar (pode informar depois)" className="sm:col-span-2"><Input value={f.dieTool ?? ''} onChange={(e) => set('dieTool', e.target.value)} aria-label="Faca" /></Field>}
          <div className="sm:col-span-2">
            <p className="mb-1.5 text-xs font-semibold text-ink-soft">Arte ou justificativa de pendência <span className="text-magenta-500">*</span></p>
            <div className="mb-2 flex gap-2">
              {(['arquivo', 'pendente'] as const).map((m) => <button type="button" key={m} onClick={() => { setArtMode(m); setErrors((e) => ({ ...e, art: '' })); }} className={cls('rounded-lg px-3 py-1.5 text-xs font-semibold', artMode === m ? 'bg-royal-50 text-royal-700 ring-1 ring-royal-200' : 'text-ink-soft')}>{m === 'arquivo' ? 'Anexar arquivo' : 'Arte pendente'}</button>)}
            </div>
            {artMode === 'arquivo' ? (
              <div className="grid grid-cols-[minmax(0,1fr)_90px] gap-2">
                <label className={cls('flex h-10 cursor-pointer items-center truncate rounded-xl border border-dashed px-3 text-sm', err('art') ? 'border-rose-400 text-rose-600' : 'border-slate-300 text-ink-soft')}>
                  {f.artFile ?? 'Selecionar PDF da arte'}
                  <input type="file" accept=".pdf,.ai,.cdr,.tif" className="sr-only" aria-label="Arquivo da arte" onChange={(e) => set('artFile', e.target.files?.[0]?.name)} />
                </label>
                <Input value={f.artRev ?? ''} onChange={(e) => set('artRev', e.target.value.toUpperCase().slice(0, 2))} placeholder="Rev." aria-label="Revisão" />
              </div>
            ) : (
              <Textarea value={f.pendingJustification ?? ''} onChange={(e) => set('pendingJustification', e.target.value)} placeholder="Ex.: cliente enviará a revisão G até quinta-feira" aria-label="Justificativa de pendência" className={err('art') ? 'border-rose-400' : ''} />
            )}
            {err('art') && <p className="mt-1 text-xs font-medium text-rose-600">{err('art')}</p>}
          </div>
          <Field label="Número da OP" hint="Deixe em branco para numeração automática" className="sm:col-span-2"><Input value={f.number ?? ''} onChange={(e) => set('number', e.target.value.toUpperCase())} placeholder="OP-AAAA-NNNN" aria-label="Número da OP" /></Field>
          <Field label="Observações" className="sm:col-span-2"><Textarea className="min-h-[60px]" value={f.notes} onChange={(e) => set('notes', e.target.value)} /></Field>
        </div>
        <aside className="space-y-3 lg:sticky lg:top-0 lg:self-start">
          <div className="rounded-2xl bg-slate-50 p-4">
            <p className="mb-2 flex items-center gap-2 text-sm font-bold"><Calculator className="h-4 w-4" /> Cálculo estimado</p>
            {calc && (
              <dl className="space-y-1 text-sm">
                <div className="flex justify-between"><dt>Tiragem (folhas)</dt><dd className="font-bold tabular-nums">{calc.sheets.toLocaleString('pt-BR')}</dd></div>
                <div className="flex justify-between"><dt>Acerto / perda</dt><dd className="tabular-nums">+{calc.spoilageSheets}</dd></div>
                <div className="flex justify-between"><dt>Folhas de material</dt><dd className="font-bold tabular-nums">{calc.totalSheets.toLocaleString('pt-BR')}</dd></div>
                <div className="flex justify-between"><dt>Chapas</dt><dd className="font-bold tabular-nums">{calc.plates}</dd></div>
              </dl>
            )}
            <p className="mt-2 text-[11px] text-ink-muted">Estimativa pela regra do produto ({spec ? `${spec.spoilagePct}% + ${spec.setupSheetsPerPlate} fl/chapa` : 'padrão 3% + 10 fl/chapa'}). A confirmação final vem do apontamento da produção.</p>
          </div>
          {order && <div className="rounded-2xl border border-slate-100 p-4 text-xs text-ink-soft"><p className="font-bold text-ink">{pv(order.number)}</p><p>{order.customerName}</p><p>Status: {order.commercialStatus}</p></div>}
        </aside>
      </div>
    </Modal>
  );
}

function emptyInput(): NewOpInput {
  return { orderId: '', itemId: '', quantity: NaN, dueDate: '', materialId: '', sheetW: 0, sheetH: 0, openW: 0, openH: 0, colorsFront: NaN, colorsBack: 0, impositions: 1, sheets: NaN, finishing: [], sector: '', notes: '' };
}
