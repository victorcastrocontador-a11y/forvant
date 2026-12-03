import { useEffect, useState } from 'react';
import { MessageSquareText, Save, SlidersHorizontal } from 'lucide-react';
import type { DbState, OpStatus } from '../../../types';
import { attempt, OFFSET_PERM, useCurrentUser, useStore } from '../../../store/StoreContext';
import { Button, Card, CardHeader, Field, Input, PageHeader, Textarea, Toggle } from '../../../components/ui';
import { useToast } from '../../../components/Toast';
import { DEFAULT_TEMPLATES, fillTemplate, NOTIFIABLE } from '../../../lib/production';
import { money } from '../../../lib/format';

type Cfg = DbState['opConfig'];

/** Seção 25.6: o Orçamentista configura custos, margens e parâmetros técnicos; o Administrador, canais e regras. */
export default function OffsetParams() {
  const { db, api } = useStore();
  const user = useCurrentUser();
  const toast = useToast();
  const canEdit = OFFSET_PERM.params(user.role);
  const [cfg, setCfg] = useState<Cfg>(db.opConfig);
  const [mats, setMats] = useState(db.materials.map((m) => ({ id: m.id, name: m.name, costPerSheet: m.costPerSheet })));
  const [machs, setMachs] = useState(db.machines.map((m) => ({ id: m.id, name: m.name, hourCost: m.hourCost, sheetsPerHour: m.sheetsPerHour })));
  useEffect(() => setCfg(db.opConfig), [db.opConfig]);
  const num = (v: string) => (v === '' ? NaN : Number(v.replace(',', '.')));
  const set = <K extends keyof Cfg>(k: K, v: Cfg[K]) => setCfg((c) => ({ ...c, [k]: v }));
  const sample = { customerName: 'Cartagel Indústria', orderNumber: 587, dueDate: new Date().toISOString().slice(0, 10), delivery: { type: 'entrega' as const, destination: 'CD de Diadema' } };

  const save = () => {
    const ok = attempt(
      () => api.saveOffsetParams({ opConfig: { platePrice: cfg.platePrice, dieCutPerThousand: cfg.dieCutPerThousand, defaultMarginPct: cfg.defaultMarginPct, minMarginPct: cfg.minMarginPct, quoteValidityDays: cfg.quoteValidityDays, notifyClient: cfg.notifyClient, clientTemplates: cfg.clientTemplates }, materials: mats, machines: machs }),
      (m) => toast.error('Parâmetros não salvos', m),
    );
    if (ok) toast.success('Parâmetros salvos', 'Valem para os próximos orçamentos; os já enviados mantêm a revisão original.');
  };

  return (
    <div>
      <PageHeader title="Parâmetros do Offset" subtitle="Custos, margens, validade dos orçamentos e mensagens automáticas ao cliente." crumbs={[{ label: 'Parâmetros do Offset' }]} actions={canEdit && <Button icon={Save} onClick={save}>Salvar parâmetros</Button>} />
      {!canEdit && <p className="mb-4 rounded-xl bg-sun-50 p-3 text-sm text-amber-800">Somente leitura: apenas Orçamentista ou Administrador alteram estes parâmetros.</p>}
      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader title="Custos e margens" icon={SlidersHorizontal} />
          <fieldset disabled={!canEdit} className="grid gap-4 sm:grid-cols-2">
            <Field label="Chapa (R$/un)"><Input inputMode="decimal" aria-label="Preço da chapa" value={Number.isNaN(cfg.platePrice) ? '' : cfg.platePrice} onChange={(e) => set('platePrice', num(e.target.value))} /></Field>
            <Field label="Corte e vinco / acabamento (R$/mil folhas)"><Input inputMode="decimal" aria-label="Acabamento por mil" value={Number.isNaN(cfg.dieCutPerThousand) ? '' : cfg.dieCutPerThousand} onChange={(e) => set('dieCutPerThousand', num(e.target.value))} /></Field>
            <Field label="Margem padrão (%)"><Input inputMode="decimal" aria-label="Margem padrão" value={Number.isNaN(cfg.defaultMarginPct) ? '' : cfg.defaultMarginPct} onChange={(e) => set('defaultMarginPct', num(e.target.value))} /></Field>
            <Field label="Margem mínima (%)" hint="Abaixo disso só Orçamentista ou Administrador"><Input inputMode="decimal" aria-label="Margem mínima" value={Number.isNaN(cfg.minMarginPct) ? '' : cfg.minMarginPct} onChange={(e) => set('minMarginPct', num(e.target.value))} /></Field>
            <Field label="Validade do orçamento (dias)"><Input type="number" aria-label="Validade" value={Number.isNaN(cfg.quoteValidityDays) ? '' : cfg.quoteValidityDays} onChange={(e) => set('quoteValidityDays', num(e.target.value))} /></Field>
          </fieldset>
          <p className="mt-5 mb-2 text-xs font-bold uppercase tracking-wide text-ink-muted">Material (custo por folha)</p>
          <fieldset disabled={!canEdit} className="grid gap-2 sm:grid-cols-2">
            {mats.map((m, i) => (
              <Field key={m.id} label={m.name}><Input inputMode="decimal" aria-label={`Custo ${m.name}`} value={Number.isNaN(m.costPerSheet) ? '' : m.costPerSheet} onChange={(e) => setMats(mats.map((x, j) => (j === i ? { ...x, costPerSheet: num(e.target.value) } : x)))} /></Field>
            ))}
          </fieldset>
          <p className="mt-5 mb-2 text-xs font-bold uppercase tracking-wide text-ink-muted">Máquinas</p>
          <fieldset disabled={!canEdit} className="space-y-2">
            {machs.map((m, i) => (
              <div key={m.id} className="grid grid-cols-[minmax(0,1fr)_110px_110px] items-end gap-2">
                <p className="pb-2 text-sm font-semibold">{m.name}</p>
                <Field label="R$/hora"><Input inputMode="decimal" aria-label={`Custo hora ${m.name}`} value={Number.isNaN(m.hourCost) ? '' : m.hourCost} onChange={(e) => setMachs(machs.map((x, j) => (j === i ? { ...x, hourCost: num(e.target.value) } : x)))} /></Field>
                <Field label="Folhas/hora"><Input inputMode="numeric" aria-label={`Velocidade ${m.name}`} value={Number.isNaN(m.sheetsPerHour) ? '' : m.sheetsPerHour} onChange={(e) => setMachs(machs.map((x, j) => (j === i ? { ...x, sheetsPerHour: num(e.target.value) } : x)))} /></Field>
              </div>
            ))}
          </fieldset>
          <p className="mt-4 text-xs text-ink-muted">Custo estimado = folhas (tiragem + acerto) × custo do material + chapas × {money(cfg.platePrice || 0)} + horas de máquina × custo/hora + acabamento por mil folhas. Preço = custo ÷ (1 − margem).</p>
        </Card>
        <Card>
          <CardHeader title="Mensagens ao cliente por status da OP" subtitle="Notas internas aparecem sempre na conversa; ao cliente, só os status com template." icon={MessageSquareText} iconClass="bg-emerald-50 text-emerald-600" />
          <fieldset disabled={!canEdit} className="space-y-4">
            <Toggle checked={cfg.notifyClient} onChange={(v) => canEdit && set('notifyClient', v)} label={cfg.notifyClient ? 'Envio ao cliente ativo' : 'Envio ao cliente desativado'} />
            {NOTIFIABLE.map((s: OpStatus) => (
              <Field key={s} label={s} hint={cfg.clientTemplates[s]?.trim() ? `Prévia: ${fillTemplate(cfg.clientTemplates[s]!, sample)}` : 'Vazio = não avisa o cliente neste status'}>
                <Textarea className="min-h-[52px]" aria-label={`Template ${s}`} value={cfg.clientTemplates[s] ?? ''} onChange={(e) => set('clientTemplates', { ...cfg.clientTemplates, [s]: e.target.value })} />
              </Field>
            ))}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
              <span>Variáveis: {'{cliente}'} {'{pedido}'} {'{prazo}'} {'{entrega}'}. O número da OP, custos e dados técnicos nunca vão ao cliente.</span>
              <button type="button" className="font-semibold text-royal-600" onClick={() => set('clientTemplates', structuredClone(DEFAULT_TEMPLATES))}>Restaurar padrão</button>
            </div>
          </fieldset>
        </Card>
      </div>
    </div>
  );
}
