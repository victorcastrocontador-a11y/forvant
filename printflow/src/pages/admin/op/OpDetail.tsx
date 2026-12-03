import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AlarmClock, AlertTriangle, ArrowRight, Ban, Check, CheckCircle2, ClipboardCheck, FileText, Lock, PackageCheck, Play, Printer, RotateCcw, Save, ShieldAlert, Square, Unlock, Upload, Wrench, XCircle } from 'lucide-react';
import type { OpStatus, ProductionOrder } from '../../../types';
import { attempt, canSeeMoney, OP_PERM, useCurrentUser, useStore } from '../../../store/StoreContext';
import { Breadcrumbs, Button, Card, CardHeader, EmptyState, Field, Input, Modal, Select, Tabs, Textarea } from '../../../components/ui';
import { OpDocument } from '../../../components/admin/OpDocument';
import { OpStatusBadge } from './OpList';
import { useToast } from '../../../components/Toast';
import { actualCost, artApproved, currentRevision, effectiveIdx, idx, isLate, isReleased, OP_FLOW, plannedCost, pointing, prerequisite, pv } from '../../../lib/production';
import { cls, fmtDate, fmtDateTime, money } from '../../../lib/format';

const rid = () => `req-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
const localNow = () => {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
};

type TabId = 'spec' | 'arte' | 'apont' | 'custos' | 'doc' | 'hist' | 'ocor';

export default function OpDetail() {
  const { id } = useParams();
  const { db } = useStore();
  const op = db.productionOrders.find((x) => x.id === id || x.number === id);
  const [tab, setTab] = useState<TabId>('spec');
  if (!op) return <EmptyState icon={FileText} title="OP não encontrada" description="Confira o número ou o link." action={<Link to="/admin/ops" className="font-semibold text-royal-600">Voltar à lista</Link>} />;
  return <OpView op={op} tab={tab} setTab={setTab} />;
}

function OpView({ op, tab, setTab }: { op: ProductionOrder; tab: TabId; setTab: (t: TabId) => void }) {
  const { db, api } = useStore();
  const user = useCurrentUser();
  const toast = useToast();
  const [move, setMove] = useState<{ to: OpStatus; reason: string; exception: boolean } | null>(null);
  const [block, setBlock] = useState<{ reason: string } | null>(null);
  const [late, setLate] = useState('');
  const order = db.orders.find((o) => o.id === op.orderId);
  const fi = effectiveIdx(op);
  const next = op.status === 'Bloqueada' || op.status === 'Cancelada' || op.status === 'Concluída' ? null : OP_FLOW[fi + 1];
  const nextPre = next ? prerequisite(db, op, next) : null;
  const viaPointing: OpStatus[] = ['Impressão', 'Acabamento', 'Conferência', 'Pronta', 'Concluída'];

  const doMove = (to: OpStatus, reason?: string, exception?: boolean) => attempt(() => api.changeOpStatus(op.id, to, { reason, exception }), (m) => toast.error('Transição bloqueada', m)) && (toast.success(`OP em "${to}"`), true);

  return (
    <div>
      <Breadcrumbs items={[{ label: 'Produção' }, { label: 'Ordens de produção', to: '/admin/ops' }, { label: op.number }]} home="/admin" />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex flex-wrap items-center gap-3 text-2xl font-extrabold tracking-tight">{op.number} <OpStatusBadge s={op.status} />{isLate(op) && <span className="rounded-md bg-rose-50 px-2 py-0.5 text-[11px] font-bold text-rose-600">ATRASADA</span>}{op.simulated && <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px]">massa de teste</span>}</h1>
          <p className="mt-1 text-sm text-ink-soft">
            {order ? <Link to={`/admin/pedidos?id=${order.id}`} className="font-semibold text-royal-600">{pv(op.orderNumber)}</Link> : pv(op.orderNumber)} · {op.customerName} · {op.productName} · {op.quantity.toLocaleString('pt-BR')} un · prazo {fmtDate(op.dueDate)} · origem: {op.origin}
            {op.offsetQuoteId && (() => { const oq = db.offsetQuotes.find((x) => x.id === op.offsetQuoteId); return oq ? <> · <Link to={`/admin/orcamentos-offset?id=${oq.id}`} className="font-semibold text-grape-700">{oq.number}</Link></> : null; })()}
            {op.conversationId && <> · <Link to={`/admin/whatsapp?c=${op.conversationId}`} className="font-semibold text-emerald-600">conversa WhatsApp</Link></>}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {next && !viaPointing.includes(next) && (
            <Button icon={ArrowRight} onClick={() => doMove(next)} title={nextPre ?? ''}>Avançar para {next}</Button>
          )}
          {op.status !== 'Concluída' && op.status !== 'Cancelada' && <Button variant="outline" onClick={() => setMove({ to: next ?? 'Concluída', reason: '', exception: false })}>Mover para…</Button>}
          {op.status === 'Bloqueada' ? (
            <Button variant="outline" icon={Unlock} onClick={() => setBlock({ reason: '' })}>Desbloquear</Button>
          ) : op.status !== 'Concluída' && op.status !== 'Cancelada' && <Button variant="outline" icon={Ban} className="text-rose-600" onClick={() => setBlock({ reason: '' })}>Bloquear</Button>}
        </div>
      </div>

      {/* Roteiro de etapas */}
      <div className="mt-5 overflow-x-auto pb-2">
        <ol className="flex min-w-[980px] items-center gap-1">
          {OP_FLOW.map((s, i) => (
            <li key={s} className={cls('flex-1 rounded-lg px-2 py-1.5 text-center text-[10px] font-semibold', i < fi ? 'bg-emerald-50 text-emerald-700' : i === fi ? 'bg-royal-600 text-white' : 'bg-slate-100 text-ink-muted', i === fi && op.status === 'Bloqueada' && 'bg-rose-600')}>
              {i < fi && <Check className="mr-0.5 inline h-3 w-3" />}{s === 'Impressão' ? 'Impressão' : s}
            </li>
          ))}
        </ol>
      </div>
      {next && nextPre && !viaPointing.includes(next) && <p className="mt-2 flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-800"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> Para avançar a "{next}": {nextPre}</p>}
      {op.status === 'Bloqueada' && <p className="mt-2 flex items-start gap-2 rounded-xl bg-rose-50 p-3 text-sm font-semibold text-rose-700"><Ban className="mt-0.5 h-4 w-4 shrink-0" /> Bloqueada em "{op.statusBeforeBlock}": {op.blockedReason}</p>}
      {op.status === 'Cancelada' && op.cancellation && <p className="mt-2 rounded-xl bg-slate-100 p-3 text-sm">Cancelada em {fmtDateTime(op.cancellation.at)} por {op.cancellation.by}: {op.cancellation.reason}{canSeeMoney(user.role) && op.cancellation.incurredCost ? ` · custos incorridos ${money(op.cancellation.incurredCost)}` : ''}</p>}
      {isLate(op) && (
        <div className="mt-2 flex flex-wrap items-center gap-2 rounded-xl bg-rose-50 p-3 text-sm text-rose-700">
          <AlarmClock className="h-4 w-4" /> Prazo {fmtDate(op.dueDate)} vencido.
          {op.lateJustification ? <span>Justificativa: {op.lateJustification}</span> : (
            <span className="flex flex-1 gap-2"><Input value={late} onChange={(e) => setLate(e.target.value)} placeholder="Justificar atraso" className="h-8" aria-label="Justificativa do atraso" /><Button size="sm" onClick={() => attempt(() => api.justifyLate(op.id, late), (m) => toast.error('Erro', m)) && toast.success('Justificativa registrada')}>Registrar</Button></span>
          )}
        </div>
      )}

      <div className="mt-5 mb-4">
        <Tabs value={tab} onChange={setTab} tabs={[
          { id: 'spec', label: 'Especificação' },
          { id: 'arte', label: `Arte (${op.art.revisions.length})` },
          { id: 'apont', label: `Apontamentos (${op.pointings.length})` },
          ...(OP_PERM.costs(user.role) ? [{ id: 'custos' as TabId, label: 'Custos' }] : []),
          { id: 'doc', label: `Documento (${op.docVersions.length})` },
          { id: 'hist', label: `Histórico (${op.history.length})` },
          { id: 'ocor', label: `Ocorrências (${op.occurrences.length})` },
        ]} />
      </div>
      {tab === 'spec' && <SpecTab op={op} />}
      {tab === 'arte' && <ArtTab op={op} />}
      {tab === 'apont' && <PointingTab op={op} />}
      {tab === 'custos' && <CostTab op={op} />}
      {tab === 'doc' && <DocTab op={op} />}
      {tab === 'hist' && <HistoryTab op={op} />}
      {tab === 'ocor' && <OccurrenceTab op={op} />}

      <Modal open={!!move} onClose={() => setMove(null)} size="sm" title="Mover OP para…" subtitle="Pré-requisitos são verificados. Exceção só pelo Administrador, com justificativa." footer={<><Button variant="outline" onClick={() => setMove(null)}>Voltar</Button><Button onClick={() => move && doMove(move.to, move.reason || undefined, move.exception) && setMove(null)}>Confirmar</Button></>}>
        {move && (
          <div className="space-y-3">
            <Field label="Novo status"><Select value={move.to} onChange={(e) => setMove({ ...move, to: e.target.value as OpStatus })} aria-label="Novo status">{OP_FLOW.slice(fi + 1).map((s) => <option key={s}>{s}</option>)}{op.status === 'Bloqueada' && op.statusBeforeBlock && <option>{op.statusBeforeBlock}</option>}</Select></Field>
            {prerequisite(db, op, move.to) && <p className="rounded-xl bg-amber-50 p-3 text-xs text-amber-800">{prerequisite(db, op, move.to)}</p>}
            {OP_PERM.exception(user.role) && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={move.exception} onChange={(e) => setMove({ ...move, exception: e.target.checked })} /> Liberar por exceção (registra na auditoria)</label>}
            <Field label="Observação / justificativa"><Textarea value={move.reason} onChange={(e) => setMove({ ...move, reason: e.target.value })} aria-label="Justificativa" /></Field>
          </div>
        )}
      </Modal>
      <Modal open={!!block} onClose={() => setBlock(null)} size="sm" title={op.status === 'Bloqueada' ? 'Desbloquear OP' : 'Bloquear OP'} subtitle={op.status === 'Bloqueada' ? 'Informe como o problema foi resolvido.' : 'Ex.: falta de material. O motivo aparece para produção e gestão.'} footer={<><Button variant="outline" onClick={() => setBlock(null)}>Voltar</Button><Button variant={op.status === 'Bloqueada' ? 'primary' : 'danger'} onClick={() => { if (!block) return; const ok = attempt(() => (op.status === 'Bloqueada' ? api.unblockOp(op.id, block.reason) : api.blockOp(op.id, block.reason)), (m) => toast.error('Erro', m)); if (ok) { toast.success(op.status === 'Bloqueada' ? 'OP desbloqueada' : 'OP bloqueada'); setBlock(null); } }}>{op.status === 'Bloqueada' ? 'Desbloquear' : 'Bloquear'}</Button></>}>
        <Field label="Motivo" required><Textarea value={block?.reason ?? ''} onChange={(e) => setBlock({ reason: e.target.value })} aria-label="Motivo do bloqueio" /></Field>
      </Modal>
    </div>
  );
}

/* ---------------- Especificação ---------------- */

function SpecTab({ op }: { op: ProductionOrder }) {
  const { db, api } = useStore();
  const user = useCurrentUser();
  const toast = useToast();
  const released = isReleased(op);
  const [f, setF] = useState(op);
  const [reason, setReason] = useState('');
  useEffect(() => setF(op), [op]);
  const order = db.orders.find((o) => o.id === op.orderId);
  const role = user.role;
  const closed = op.status === 'Concluída' || op.status === 'Cancelada';
  const canPlan = OP_PERM.planning(role) && !closed && !(role === 'atendimento' && released);
  const critLocked = released && role !== 'admin';
  const prodOnly = released && role === 'producao';
  const dis = (k: keyof ProductionOrder) => !canPlan || closed || (critLocked && ['quantity', 'materialId', 'sheetW', 'sheetH', 'openW', 'openH', 'colorsFront', 'colorsBack', 'impositions', 'sheets'].includes(k)) || (prodOnly && !['machineId', 'techNotes', 'dieTool'].includes(k)) || (released && k === 'dueDate' && role !== 'admin');
  const set = <K extends keyof ProductionOrder>(k: K, v: ProductionOrder[K]) => setF({ ...f, [k]: v });
  const num = (v: string) => (v === '' ? NaN : Number(v.replace(',', '.')));
  const save = () => {
    const keys: (keyof ProductionOrder)[] = ['quantity', 'dueDate', 'materialId', 'sheetW', 'sheetH', 'openW', 'openH', 'colorsFront', 'colorsBack', 'impositions', 'sheets', 'finishing', 'dieTool', 'machineId', 'sector', 'notes', 'techNotes'];
    const patch: Partial<ProductionOrder> = {};
    keys.forEach((k) => {
      if (JSON.stringify(f[k]) !== JSON.stringify(op[k])) (patch as Record<string, unknown>)[k] = f[k];
    });
    if (!Object.keys(patch).length) return toast.info('Nada para salvar');
    for (const k of ['quantity', 'colorsFront', 'colorsBack', 'impositions', 'sheets'] as const) {
      const v = patch[k] as number | undefined;
      if (v !== undefined && (!Number.isInteger(v) || v < (k === 'colorsBack' ? 0 : 1))) return toast.error(`Valor inválido em ${k === 'sheets' ? 'Tiragem' : k === 'quantity' ? 'Quantidade' : k === 'impositions' ? 'Montagem' : 'Cores'}`, 'Use um número inteiro positivo.');
    }
    let warnings: string[] = [];
    const ok = attempt(() => (warnings = api.updateOp(op.id, patch, reason || undefined)), (m) => toast.error('Alteração não permitida', m));
    if (ok) {
      toast.success('OP atualizada', 'Valores anterior e novo registrados no histórico.');
      warnings.forEach((w) => toast.info('Atenção', w));
      setReason('');
    }
  };
  const mat = db.materials.find((m) => m.id === f.materialId);
  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
      <Card>
        <CardHeader title="Especificação técnica" subtitle={released ? (role === 'admin' ? 'OP liberada: alterações críticas exigem motivo e voltam a OP para revalidação' : 'OP liberada: campos críticos bloqueados') : 'Planejamento: alterações registradas no histórico'} icon={released ? Lock : Wrench} />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Quantidade (un)"><Input type="number" aria-label="Quantidade" value={Number.isNaN(f.quantity) ? '' : f.quantity} disabled={dis('quantity')} onChange={(e) => set('quantity', num(e.target.value))} /></Field>
          <Field label="Prazo"><Input type="date" aria-label="Prazo" value={f.dueDate} disabled={dis('dueDate')} onChange={(e) => set('dueDate', e.target.value)} /></Field>
          <Field label="Material / gramatura"><Select aria-label="Material" value={f.materialId} disabled={dis('materialId')} onChange={(e) => set('materialId', e.target.value)}>{db.materials.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</Select></Field>
          <Field group label="Folha (cm)"><div className="grid grid-cols-2 gap-2"><Input type="text" inputMode="decimal" aria-label="Largura da folha" value={f.sheetW} disabled={dis('sheetW')} onChange={(e) => set('sheetW', num(e.target.value))} /><Input type="text" inputMode="decimal" aria-label="Altura da folha" value={f.sheetH} disabled={dis('sheetH')} onChange={(e) => set('sheetH', num(e.target.value))} /></div></Field>
          <Field group label="Produto aberto (cm)"><div className="grid grid-cols-2 gap-2"><Input type="text" inputMode="decimal" aria-label="Largura do produto" value={f.openW} disabled={dis('openW')} onChange={(e) => set('openW', num(e.target.value))} /><Input type="text" inputMode="decimal" aria-label="Altura do produto" value={f.openH} disabled={dis('openH')} onChange={(e) => set('openH', num(e.target.value))} /></div></Field>
          <Field group label="Cores (frente x verso)"><div className="grid grid-cols-2 gap-2"><Input type="number" aria-label="Cores frente" value={Number.isNaN(f.colorsFront) ? '' : f.colorsFront} disabled={dis('colorsFront')} onChange={(e) => set('colorsFront', num(e.target.value))} /><Input type="number" aria-label="Cores verso" value={Number.isNaN(f.colorsBack) ? '' : f.colorsBack} disabled={dis('colorsBack')} onChange={(e) => set('colorsBack', num(e.target.value))} /></div></Field>
          <Field label="Montagem"><Input type="number" aria-label="Montagem" value={Number.isNaN(f.impositions) ? '' : f.impositions} disabled={dis('impositions')} onChange={(e) => { const v = num(e.target.value); setF({ ...f, impositions: v, sheets: v > 0 ? Math.ceil(f.quantity / v) : f.sheets }); }} /></Field>
          <Field label="Tiragem (folhas)"><Input type="number" aria-label="Tiragem" value={Number.isNaN(f.sheets) ? '' : f.sheets} disabled={dis('sheets')} onChange={(e) => set('sheets', num(e.target.value))} /></Field>
          <Field label="Máquina"><Select aria-label="Máquina" value={f.machineId ?? ''} disabled={dis('machineId')} onChange={(e) => set('machineId', e.target.value || undefined)}><option value="">—</option>{db.machines.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</Select></Field>
          <Field label="Setor"><Select aria-label="Setor" value={f.sector} disabled={dis('sector')} onChange={(e) => set('sector', e.target.value)}><option value="">—</option>{['Impressão offset', 'Pré-impressão', 'Acabamento'].map((x) => <option key={x}>{x}</option>)}</Select></Field>
          <Field label="Faca / molde"><Input aria-label="Faca" value={f.dieTool ?? ''} disabled={dis('dieTool')} onChange={(e) => set('dieTool', e.target.value)} /></Field>
          <Field label="Acabamentos"><Input value={f.finishing.join(', ')} disabled /></Field>
          <Field label="Observações" className="sm:col-span-2 lg:col-span-3"><Textarea className="min-h-[50px]" value={f.notes} disabled={dis('notes')} onChange={(e) => set('notes', e.target.value)} /></Field>
          <Field label="Observações técnicas (produção)" className="sm:col-span-2 lg:col-span-3"><Textarea className="min-h-[50px]" aria-label="Observações técnicas" value={f.techNotes} disabled={dis('techNotes')} onChange={(e) => set('techNotes', e.target.value)} /></Field>
          {released && role === 'admin' && <Field label="Motivo da alteração controlada" required className="sm:col-span-2 lg:col-span-3"><Input aria-label="Motivo da alteração" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Obrigatório para campos críticos e prazo" /></Field>}
        </div>
        {canPlan ? <Button className="mt-4" icon={Save} onClick={save}>Salvar alterações</Button> : <p className="mt-4 flex items-center gap-2 text-xs text-ink-muted"><Lock className="h-3.5 w-3.5" /> {closed ? `OP ${op.status.toLowerCase()}.` : 'Seu perfil apenas consulta a especificação.'}</p>}
      </Card>
      <div className="space-y-4">
        <Card>
          <CardHeader title="Cálculo estimado" subtitle="Regra do produto — confirmação no apontamento" />
          <dl className="space-y-1 text-sm">
            <div className="flex justify-between"><dt>Tiragem</dt><dd className="font-bold tabular-nums">{op.sheets.toLocaleString('pt-BR')} folhas</dd></div>
            <div className="flex justify-between"><dt>Acerto / perda estimada</dt><dd className="tabular-nums">+{op.spoilageSheets} folhas</dd></div>
            <div className="flex justify-between"><dt>Chapas</dt><dd className="font-bold tabular-nums">{op.plates}</dd></div>
            <div className="flex justify-between"><dt>Material necessário</dt><dd className="tabular-nums">{op.sheets + op.spoilageSheets} fl</dd></div>
            <div className={cls('flex justify-between', mat && mat.stock < op.sheets + op.spoilageSheets ? 'font-semibold text-rose-600' : '')}><dt>Estoque de {mat?.name}</dt><dd className="tabular-nums">{mat?.stock ?? 0} fl</dd></div>
          </dl>
        </Card>
        {order && (
          <Card>
            <CardHeader title={`Pedido ${pv(order.number)}`} subtitle={`${order.commercialStatus} · produção: ${order.productionStatus}`} />
            <ul className="space-y-1 text-sm">{order.items.map((i) => <li key={i.id} className="flex justify-between gap-2"><span>{i.productName}<span className="block text-xs text-ink-muted">{i.summary.slice(0, 3).join(' · ')}</span></span>{canSeeMoney(role) && <b>{money(i.price)}</b>}</li>)}</ul>
            {canSeeMoney(role) && <p className="mt-2 border-t border-dashed pt-2 text-sm font-bold">Valor do pedido: {money(order.total)}</p>}
          </Card>
        )}
      </div>
    </div>
  );
}

/* ---------------- Arte ---------------- */

function ArtTab({ op }: { op: ProductionOrder }) {
  const { api } = useStore();
  const user = useCurrentUser();
  const toast = useToast();
  const [file, setFile] = useState<string>();
  const [rev, setRev] = useState('');
  const [note, setNote] = useState('');
  const [just, setJust] = useState(op.art.pendingJustification ?? '');
  const [exc, setExc] = useState('');
  const cur = currentRevision(op);
  const nextLetter = cur ? String.fromCharCode(cur.rev.charCodeAt(cur.rev.length - 1) + 1) : 'A';
  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
      <Card>
        <CardHeader title="Revisões da arte" subtitle="A revisão vigente precisa estar aprovada para liberar e imprimir" />
        {op.art.revisions.length ? (
          <ol className="space-y-2">
            {[...op.art.revisions].reverse().map((r, i) => (
              <li key={r.rev} className={cls('rounded-xl border p-3 text-sm', i === 0 ? 'border-royal-200 bg-royal-50/40' : 'border-slate-100 opacity-80')}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="flex items-center gap-2 font-semibold"><FileText className="h-4 w-4 text-royal-600" /> {r.fileName} <span className="rounded bg-white px-1.5 text-xs ring-1 ring-slate-200">rev. {r.rev}</span>{i === 0 ? <span className="text-[10px] font-bold text-royal-700">VIGENTE</span> : <span className="text-[10px] text-ink-muted">histórico</span>}</span>
                  <span className={cls('rounded-md px-2 py-0.5 text-[11px] font-semibold', r.status === 'Aprovada' ? 'bg-emerald-50 text-emerald-700' : r.status === 'Reprovada' ? 'bg-rose-50 text-rose-700' : 'bg-amber-50 text-amber-700')}>{r.status}</span>
                </div>
                <p className="mt-1 text-xs text-ink-muted">Enviada {fmtDateTime(r.uploadedAt)} por {r.uploadedBy}{r.decidedAt && ` · ${r.status.toLowerCase()} em ${fmtDateTime(r.decidedAt)} por ${r.decidedBy}`}{r.note && ` — ${r.note}`}</p>
              </li>
            ))}
          </ol>
        ) : (
          <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">Sem arte anexada.{op.art.pendingJustification && <> Justificativa: <b>{op.art.pendingJustification}</b></>}</p>
        )}
        {op.art.exception && <p className="mt-3 flex items-start gap-2 rounded-xl bg-rose-50 p-3 text-sm text-rose-700"><ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" /> Liberação excepcional sem arte aprovada: {op.art.exception.reason} — {op.art.exception.by}, {fmtDateTime(op.art.exception.at)}</p>}
        {cur?.status === 'Pendente' && OP_PERM.artDecide(user.role) && (
          <div className="mt-4 space-y-2 rounded-2xl bg-slate-50 p-4">
            <p className="text-sm font-bold">Decidir revisão {cur.rev}</p>
            <Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Comentário (obrigatório para reprovar)" aria-label="Comentário da arte" className="min-h-[50px]" />
            <div className="flex gap-2">
              <Button size="sm" variant="success" icon={CheckCircle2} onClick={() => attempt(() => api.decideOpArt(op.id, true, note), (m) => toast.error('Erro', m)) && (toast.success(`Revisão ${cur.rev} aprovada`), setNote(''))}>Aprovar arte</Button>
              <Button size="sm" variant="outline" icon={XCircle} className="text-rose-600" onClick={() => attempt(() => api.decideOpArt(op.id, false, note), (m) => toast.error('Erro', m)) && (toast.success(`Revisão ${cur.rev} reprovada`), setNote(''))}>Reprovar</Button>
            </div>
          </div>
        )}
      </Card>
      <div className="space-y-4">
        {OP_PERM.artUpload(user.role) && op.status !== 'Concluída' && op.status !== 'Cancelada' && (
          <Card>
            <CardHeader title="Anexar nova revisão" icon={Upload} />
            <label className="flex h-10 cursor-pointer items-center truncate rounded-xl border border-dashed border-slate-300 px-3 text-sm text-ink-soft hover:border-royal-300">{file ?? 'Selecionar PDF'}<input type="file" accept=".pdf,.ai,.cdr,.tif" className="sr-only" aria-label="Arquivo da nova revisão" onChange={(e) => setFile(e.target.files?.[0]?.name)} /></label>
            <Field label="Revisão" className="mt-3"><Input value={rev} onChange={(e) => setRev(e.target.value.toUpperCase().slice(0, 2))} placeholder={nextLetter} aria-label="Letra da revisão" /></Field>
            <Button size="sm" className="mt-3" onClick={() => file && attempt(() => api.uploadOpArt(op.id, file, rev || nextLetter), (m) => toast.error('Erro', m)) && (toast.success('Revisão anexada', 'Exige nova aprovação.'), setFile(undefined), setRev(''))}>Anexar</Button>
            <p className="mt-2 text-[11px] text-ink-muted">A revisão anterior permanece no histórico e a OP volta para "Arte recebida".</p>
          </Card>
        )}
        {!cur && (
          <Card>
            <CardHeader title="Justificativa da pendência" />
            <Textarea value={just} onChange={(e) => setJust(e.target.value)} aria-label="Justificativa da arte" />
            <Button size="sm" className="mt-2" onClick={() => attempt(() => api.setArtJustification(op.id, just), (m) => toast.error('Erro', m)) && toast.success('Justificativa registrada')}>Salvar justificativa</Button>
          </Card>
        )}
        {OP_PERM.exception(user.role) && !artApproved(op) && effectiveIdx(op) < idx('Liberada para produção') && op.status !== 'Cancelada' && (
          <Card className="border-rose-100">
            <CardHeader title="Liberação excepcional" subtitle="Libera sem arte aprovada — fica na auditoria" icon={ShieldAlert} iconClass="bg-rose-50 text-rose-600" />
            <Textarea value={exc} onChange={(e) => setExc(e.target.value)} placeholder="Motivo (mín. 10 caracteres)" aria-label="Motivo da liberação excepcional" />
            <Button size="sm" variant="danger" className="mt-2" onClick={() => attempt(() => api.changeOpStatus(op.id, 'Liberada para produção', { exception: true, reason: exc }), (m) => toast.error('Não liberada', m)) && toast.success('Liberada por exceção')}>Liberar por exceção</Button>
          </Card>
        )}
      </div>
    </div>
  );
}

/* ---------------- Apontamentos ---------------- */

function useOnce() {
  const [busy, setBusy] = useState(false);
  const [key, setKey] = useState(rid());
  /** Botão com estado de processamento + chave de idempotência: clique duplo não duplica registros (OP-041). */
  const run = (fn: (k: string) => boolean, onOk: () => void) => {
    if (busy) return;
    setBusy(true);
    setTimeout(() => {
      if (fn(key)) {
        setKey(rid());
        onOk();
      }
      setBusy(false);
    }, 300);
  };
  return { busy, run };
}

function PointingTab({ op }: { op: ProductionOrder }) {
  const { db, api } = useStore();
  const user = useCurrentUser();
  const toast = useToast();
  const once = useOnce();
  const can = OP_PERM.stages(user.role) && op.status !== 'Cancelada' && op.status !== 'Concluída';
  const pPrint = pointing(op, 'Impressão');
  const pFin = pointing(op, 'Acabamento');
  const pConf = pointing(op, 'Conferência');
  const [ps, setPs] = useState({ machineId: op.machineId ?? '', operator: '', startedAt: localNow(), plannedQty: String(op.sheets) });
  const [pf, setPf] = useState({ producedQty: '', lossQty: '0', lossReason: '', finishedAt: localNow() });
  const [fs, setFs] = useState({ operator: '', tool: op.dieTool ?? '', sentQty: '' });
  const [ff, setFf] = useState({ producedQty: '', lossQty: '0', lossReason: '' });
  const [cf, setCf] = useState({ approvedQty: '', rejectedQty: '0', note: '', reason: '', classification: '' });
  const [cl, setCl] = useState({ type: 'retirada' as 'retirada' | 'entrega', destination: '' });
  const [rev, setRev] = useState<{ id: string; reason: string } | null>(null);
  const int = (v: string) => (v.trim() === '' ? NaN : Number(v.replace(',', '.')));
  const safe = (fn: (k: string) => void, msg: string) => once.run((k) => attempt(() => fn(k), (m) => toast.error('Apontamento não salvo', m)), () => toast.success(msg));

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
      <Card>
        <CardHeader title="Apontamentos" subtitle="Impressão em folhas · acabamento e conferência em unidades" icon={ClipboardCheck} />
        {op.pointings.length ? (
          <ul className="space-y-2">
            {op.pointings.map((p) => (
              <li key={p.id} className={cls('rounded-xl border p-3 text-sm', p.status === 'Estornado' ? 'border-slate-100 bg-slate-50 text-ink-muted line-through' : 'border-slate-100')}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <b>{p.stage}</b>
                  <span className="text-xs">{p.status}{p.status === 'Estornado' && p.reversal && ` — ${p.reversal.reason}`}</span>
                </div>
                <p className="text-xs text-ink-soft">
                  {p.stage === 'Impressão' && <>Máquina {db.machines.find((m) => m.id === p.machineId)?.name} · operador {p.operator} · início {fmtDateTime(p.startedAt)} · planejado {p.plannedQty} fl{p.finishedAt && <> · fim {fmtDateTime(p.finishedAt)} · produzido <b>{p.producedQty}</b> · perda <b>{p.lossQty}</b>{p.lossReason && ` (${p.lossReason})`}</>}</>}
                  {p.stage === 'Acabamento' && <>Responsável {p.operator} · faca {p.tool ?? '—'} · enviado {p.sentQty} fl ({p.plannedQty} un){p.status === 'Concluído' && <> · produzido <b>{p.producedQty}</b> un · perda {p.lossQty}{p.lossReason && ` (${p.lossReason})`}</>}</>}
                  {p.stage === 'Conferência' && <>Aprovado <b>{p.approvedQty}</b> · refugado {p.rejectedQty} · pedido {p.plannedQty} · {p.note}</>}
                  {' '}· registrado por {p.user}
                </p>
                {can && p.status !== 'Estornado' && <button className="mt-1 text-xs font-semibold text-rose-600 hover:underline" onClick={() => setRev({ id: p.id, reason: '' })}>Estornar apontamento</button>}
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-ink-soft">Nenhum apontamento.</p>}
        {op.divergence && (
          <div className={cls('mt-4 rounded-xl p-3 text-sm', op.divergence.kind === 'falta' ? 'bg-rose-50 text-rose-700' : 'bg-amber-50 text-amber-800')}>
            <b>{op.divergence.kind === 'falta' ? `Falta de ${op.divergence.qty} un` : `Excedente de ${op.divergence.qty} un — ${op.divergence.classification}`}</b> em relação ao pedido ({op.quantity} un). {op.divergence.reason}
            {op.divergence.approvedBy ? <span className="block text-xs">Aprovado por {op.divergence.approvedBy}</span> : user.role === 'admin' ? <Button size="sm" className="mt-2" onClick={() => attempt(() => api.approveDivergence(op.id), (m) => toast.error('Erro', m)) && toast.success('Divergência aprovada')}>Aprovar divergência</Button> : <span className="block text-xs font-semibold">Aguardando aprovação do Administrador.</span>}
          </div>
        )}
      </Card>

      <div className="space-y-4">
        {!can && <Card><p className="flex items-center gap-2 text-sm text-ink-soft"><Lock className="h-4 w-4" /> {op.status === 'Concluída' || op.status === 'Cancelada' ? `OP ${op.status.toLowerCase()}.` : 'Apontamentos são feitos pela Produção.'}</p></Card>}
        {can && op.status === 'Chapas' && (
          <Card>
            <CardHeader title="Iniciar impressão" icon={Play} iconClass="bg-tangerine-50 text-tangerine-500" />
            <div className="grid gap-3">
              <Field label="Máquina" required><Select aria-label="Máquina da impressão" value={ps.machineId} onChange={(e) => setPs({ ...ps, machineId: e.target.value })}><option value="">Selecione…</option>{db.machines.filter((m) => m.active).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</Select></Field>
              <Field label="Operador" required><Select aria-label="Operador" value={ps.operator} onChange={(e) => setPs({ ...ps, operator: e.target.value })}><option value="">Selecione…</option>{db.employees.filter((e) => ['Produção', 'Acabamento'].includes(e.department) && e.status === 'Ativo').map((e) => <option key={e.id}>{e.name}</option>)}</Select></Field>
              <Field label="Data e hora de início" required><Input type="datetime-local" aria-label="Início" value={ps.startedAt} onChange={(e) => setPs({ ...ps, startedAt: e.target.value })} /></Field>
              <Field label="Quantidade planejada (folhas)" required><Input type="number" aria-label="Quantidade planejada" value={ps.plannedQty} onChange={(e) => setPs({ ...ps, plannedQty: e.target.value })} /></Field>
              <Button loading={once.busy} icon={Play} onClick={() => safe((k) => api.startPrint(op.id, { machineId: ps.machineId, operator: ps.operator, startedAt: ps.startedAt, plannedQty: int(ps.plannedQty) }, k), 'Impressão iniciada')}>Iniciar impressão</Button>
            </div>
          </Card>
        )}
        {can && pPrint?.status === 'Em andamento' && (
          <Card>
            <CardHeader title="Finalizar impressão" subtitle={`Planejado: ${pPrint.plannedQty} folhas`} icon={Square} iconClass="bg-tangerine-50 text-tangerine-500" />
            <div className="grid gap-3">
              <Field label="Produzido (folhas boas)" required><Input type="number" aria-label="Produzido" value={pf.producedQty} onChange={(e) => setPf({ ...pf, producedQty: e.target.value })} /></Field>
              <Field label="Perda (folhas)" required><Input type="number" aria-label="Perda" value={pf.lossQty} onChange={(e) => setPf({ ...pf, lossQty: e.target.value })} /></Field>
              <Field label="Motivo da perda" required={int(pf.lossQty) > 0}><Select aria-label="Motivo da perda" value={pf.lossReason} onChange={(e) => setPf({ ...pf, lossReason: e.target.value })}><option value="">—</option>{['Acerto de máquina', 'Registro fora', 'Mancha de tinta', 'Papel danificado', 'Erro de cor'].map((x) => <option key={x}>{x}</option>)}</Select></Field>
              <Field label="Fim"><Input type="datetime-local" aria-label="Fim" value={pf.finishedAt} onChange={(e) => setPf({ ...pf, finishedAt: e.target.value })} /></Field>
              {Number.isFinite(int(pf.producedQty)) && <p className="text-xs text-ink-soft">Consumo de material: {(int(pf.producedQty) || 0) + (int(pf.lossQty) || 0)} folhas (baixa no estoque).</p>}
              <Button loading={once.busy} icon={Check} onClick={() => safe((k) => api.finishPrint(op.id, { producedQty: int(pf.producedQty), lossQty: int(pf.lossQty), lossReason: pf.lossReason, finishedAt: pf.finishedAt }, k), 'Apontamento salvo')}>Salvar apontamento</Button>
            </div>
          </Card>
        )}
        {can && pPrint?.status === 'Concluído' && !pFin && op.finishing.length > 0 && op.status !== 'Conferência' && (
          <Card>
            <CardHeader title="Enviar para acabamento" subtitle={op.finishing.join(', ')} icon={Wrench} iconClass="bg-magenta-50 text-magenta-500" />
            <div className="grid gap-3">
              <Field label="Faca / molde" required={op.finishing.some((f) => /vinco/i.test(f))}><Input aria-label="Faca do acabamento" value={fs.tool} onChange={(e) => setFs({ ...fs, tool: e.target.value })} /></Field>
              <Field label="Folhas enviadas" required hint={`Impressas: ${pPrint.producedQty}`}><Input type="number" aria-label="Folhas enviadas" value={fs.sentQty} onChange={(e) => setFs({ ...fs, sentQty: e.target.value })} /></Field>
              <Field label="Responsável" required><Select aria-label="Responsável do acabamento" value={fs.operator} onChange={(e) => setFs({ ...fs, operator: e.target.value })}><option value="">Selecione…</option>{db.employees.filter((e) => ['Produção', 'Acabamento'].includes(e.department) && e.status === 'Ativo').map((e) => <option key={e.id}>{e.name}</option>)}</Select></Field>
              <Button loading={once.busy} onClick={() => safe((k) => api.startFinishing(op.id, { operator: fs.operator, tool: fs.tool, sentQty: int(fs.sentQty) }, k), 'Enviado ao acabamento')}>Iniciar acabamento</Button>
            </div>
          </Card>
        )}
        {can && pFin?.status === 'Em andamento' && (
          <Card>
            <CardHeader title="Concluir acabamento" subtitle={`Enviado: ${pFin.sentQty} folhas = ${pFin.plannedQty} un`} icon={Check} />
            <div className="grid gap-3">
              <Field label="Produzido (un)" required><Input type="number" aria-label="Produzido no acabamento" value={ff.producedQty} onChange={(e) => setFf({ ...ff, producedQty: e.target.value })} /></Field>
              <Field label="Perda (un)"><Input type="number" aria-label="Perda no acabamento" value={ff.lossQty} onChange={(e) => setFf({ ...ff, lossQty: e.target.value })} /></Field>
              <Field label="Motivo da perda" required={int(ff.lossQty) > 0}><Input aria-label="Motivo da perda no acabamento" value={ff.lossReason} onChange={(e) => setFf({ ...ff, lossReason: e.target.value })} /></Field>
              <Button loading={once.busy} onClick={() => safe((k) => api.finishFinishing(op.id, { producedQty: int(ff.producedQty), lossQty: int(ff.lossQty), lossReason: ff.lossReason }, k), 'Acabamento concluído')}>Concluir etapa</Button>
            </div>
          </Card>
        )}
        {can && !pConf && (pFin?.status === 'Concluído' || (op.finishing.length === 0 && pPrint?.status === 'Concluído')) && (
          <Card>
            <CardHeader title="Conferência final" subtitle={`Pedido: ${op.quantity.toLocaleString('pt-BR')} un`} icon={ClipboardCheck} iconClass="bg-sun-100 text-amber-600" />
            <div className="grid gap-3">
              <Field label="Quantidade aprovada (un)" required><Input type="number" aria-label="Quantidade aprovada" value={cf.approvedQty} onChange={(e) => setCf({ ...cf, approvedQty: e.target.value })} /></Field>
              <Field label="Refugada (un)"><Input type="number" aria-label="Quantidade refugada" value={cf.rejectedQty} onChange={(e) => setCf({ ...cf, rejectedQty: e.target.value })} /></Field>
              {int(cf.approvedQty) < op.quantity && <p className="rounded-lg bg-rose-50 p-2 text-xs font-semibold text-rose-700">Falta de {op.quantity - int(cf.approvedQty)} un em relação ao pedido: exige motivo e aprovação.</p>}
              {int(cf.approvedQty) > op.quantity && (
                <Field label="Excedente — classificação" required><Select aria-label="Classificação do excedente" value={cf.classification} onChange={(e) => setCf({ ...cf, classification: e.target.value })}><option value="">Selecione…</option><option>Sobra</option><option>Estoque</option><option>Produção adicional</option></Select></Field>
              )}
              <Field label="Motivo da divergência" required={int(cf.approvedQty) < op.quantity}><Input aria-label="Motivo da divergência" value={cf.reason} onChange={(e) => setCf({ ...cf, reason: e.target.value })} /></Field>
              <Field label="Observação"><Input aria-label="Observação da conferência" value={cf.note} onChange={(e) => setCf({ ...cf, note: e.target.value })} /></Field>
              <Button loading={once.busy} onClick={() => safe((k) => api.conferOp(op.id, { approvedQty: int(cf.approvedQty), rejectedQty: int(cf.rejectedQty), note: cf.note, reason: cf.reason || undefined, classification: (cf.classification || undefined) as 'Sobra' }, k), 'Conferência registrada')}>Confirmar conferência</Button>
            </div>
          </Card>
        )}
        {can && op.status === 'Pronta' && (
          <Card>
            <CardHeader title="Concluir OP" subtitle="Atualiza o pedido conforme o destino" icon={PackageCheck} iconClass="bg-emerald-50 text-emerald-600" />
            <div className="grid gap-3">
              <Field label="Destino"><Select aria-label="Tipo de destino" value={cl.type} onChange={(e) => setCl({ ...cl, type: e.target.value as 'retirada' })}><option value="retirada">Retirada</option><option value="entrega">Entrega</option></Select></Field>
              <Field label={cl.type === 'retirada' ? 'Local de retirada' : 'Endereço de entrega'} required><Input aria-label="Destino" value={cl.destination} onChange={(e) => setCl({ ...cl, destination: e.target.value })} /></Field>
              <Button variant="success" loading={once.busy} onClick={() => safe((k) => api.concludeOp(op.id, cl, k), 'OP concluída')}>Concluir OP</Button>
            </div>
          </Card>
        )}
      </div>
      <Modal open={!!rev} onClose={() => setRev(null)} size="sm" title="Estornar apontamento" subtitle="O registro original é mantido; o consumo de material é devolvido ao estoque." footer={<><Button variant="outline" onClick={() => setRev(null)}>Voltar</Button><Button variant="danger" icon={RotateCcw} onClick={() => rev && attempt(() => api.reverseOpPointing(op.id, rev.id, rev.reason), (m) => toast.error('Erro', m)) && (toast.success('Apontamento estornado'), setRev(null))}>Estornar</Button></>}>
        <Field label="Motivo" required><Textarea value={rev?.reason ?? ''} onChange={(e) => rev && setRev({ ...rev, reason: e.target.value })} aria-label="Motivo do estorno" /></Field>
      </Modal>
    </div>
  );
}

/* ---------------- Custos ---------------- */

function CostTab({ op }: { op: ProductionOrder }) {
  const { db } = useStore();
  const p = plannedCost(db, op);
  const a = actualCost(db, op);
  const order = db.orders.find((o) => o.id === op.orderId);
  const lastPayroll = db.payrollImports.filter((i) => i.status === 'Contabilizado').sort((x, y) => y.competence.localeCompare(x.competence))[0];
  const prodPayroll = lastPayroll ? lastPayroll.rows.filter((r) => ['Produção', 'Acabamento'].includes(r.costCenter)).reduce((s, r) => s + r.gross + r.charges + r.benefits + r.provisions, 0) : 0;
  const entries = db.journal.filter((e) => e.origin.type === 'production' && e.origin.id === op.id);
  const rows: [string, number, number][] = [
    ['Material', p.material, a.material],
    ['Chapas', p.plates, a.plates],
    ['Máquina', p.machine, a.machine],
    ['Acabamento', p.finishing, a.finishing],
    ['Ocorrências (retrabalho)', 0, a.occurrences],
  ];
  return (
    <div className="grid gap-6 xl:grid-cols-2">
      <Card>
        <CardHeader title="Custo planejado × realizado" subtitle={`Centro de custo: ${op.costCenter}`} />
        <table className="w-full text-sm">
          <thead className="text-left text-[11px] uppercase text-ink-muted"><tr className="[&>th]:py-1"><th>Item</th><th className="text-right">Planejado</th><th className="text-right">Realizado</th></tr></thead>
          <tbody className="divide-y divide-slate-50">{rows.map(([l, x, y]) => <tr key={l} className="[&>td]:py-1.5"><td>{l}</td><td className="text-right tabular-nums">{money(x)}</td><td className="text-right tabular-nums">{money(y)}</td></tr>)}</tbody>
          <tfoot><tr className="border-t-2 font-extrabold [&>td]:py-2"><td>Total</td><td className="text-right tabular-nums">{money(p.total)}</td><td className="text-right tabular-nums">{money(a.total)}</td></tr></tfoot>
        </table>
        <p className="mt-2 text-xs text-ink-soft">Folhas: planejado {p.sheets} · consumido {a.sheetsUsed} · perda {a.lossSheets} ({money(a.lossCost)}). Máquina: {p.hours} h planejadas · {a.hours} h apontadas.</p>
        {order && (
          <div className="mt-4 rounded-xl bg-slate-50 p-3 text-sm">
            <p>Valor vendido ({pv(order.number)}): <b>{money(order.total)}</b> <span className="text-xs text-ink-muted">— não é alterado pela OP</span></p>
            <p>Margem gerencial: <b className={order.total - (a.total || p.total) >= 0 ? 'text-emerald-600' : 'text-rose-600'}>{money(order.total - (a.total || p.total))}</b> ({order.total ? (((order.total - (a.total || p.total)) / order.total) * 100).toFixed(1) : 0}%, sobre o custo {a.total ? 'realizado' : 'planejado'})</p>
          </div>
        )}
      </Card>
      <div className="space-y-6">
        <Card>
          <CardHeader title="Lançamentos contábeis da OP" subtitle="Consumo de material: D Materiais consumidos (5.1.01) · C Estoque (1.1.3.01)" />
          {entries.length ? <ul className="divide-y divide-slate-50 text-sm">{entries.map((e) => <li key={e.id} className="flex justify-between gap-2 py-1.5"><span>nº {e.number} · {fmtDate(e.competence)} · {e.status}<span className="block text-xs text-ink-muted">{e.history}</span></span><b className="tabular-nums">{money(e.lines.reduce((s, l) => s + l.debit, 0))}</b></li>)}</ul> : <p className="text-sm text-ink-soft">Sem consumo lançado ainda.</p>}
          <Link to="/admin/dre" className="mt-2 inline-block text-xs font-semibold text-royal-600">Ver na DRE (custos dos produtos) →</Link>
        </Card>
        <Card>
          <CardHeader title="Custo de pessoal da produção" subtitle="Somente consulta — a OP não altera a folha" />
          {lastPayroll ? <p className="text-sm">Folha {lastPayroll.competence.split('-').reverse().join('/')} (lote {lastPayroll.batchId}), centros de custo Produção e Acabamento: <b>{money(prodPayroll)}</b><span className="block text-xs text-ink-muted">Origem: resumo importado do escritório {lastPayroll.office}.</span></p> : <p className="text-sm text-ink-soft">Nenhuma folha contabilizada.</p>}
        </Card>
      </div>
    </div>
  );
}

/* ---------------- Documento ---------------- */

function DocTab({ op }: { op: ProductionOrder }) {
  const { api } = useStore();
  const toast = useToast();
  const [sel, setSel] = useState<number>(op.docVersions.at(-1)?.version ?? 0);
  const [reason, setReason] = useState('');
  useEffect(() => setSel(op.docVersions.at(-1)?.version ?? 0), [op.docVersions.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const v = op.docVersions.find((x) => x.version === sel);
  const prev = op.docVersions.find((x) => x.version === sel - 1);
  const diff = useMemo(() => (v && prev ? Object.keys(v.snapshot).filter((k) => v.snapshot[k] !== prev.snapshot[k]) : []), [v, prev]);
  const gen = () => {
    let n = 0;
    if (attempt(() => (n = api.generateOpDoc(op.id, op.docVersions.length ? reason : 'Emissão')), (m) => toast.error('Documento não gerado', m))) {
      toast.success(`Documento v${n} gerado`);
      setReason('');
    }
  };
  return (
    <div className="grid gap-6 xl:grid-cols-[300px_minmax(0,1fr)]">
      <Card>
        <CardHeader title="Versões" icon={Printer} />
        {op.docVersions.length > 0 && <Field label="Motivo da reimpressão" required><Input value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Motivo da reimpressão" /></Field>}
        <Button className="mt-3 w-full" icon={FileText} onClick={gen}>{op.docVersions.length ? 'Gerar nova versão' : 'Gerar documento'}</Button>
        <ul className="mt-4 space-y-1">
          {[...op.docVersions].reverse().map((x, i) => (
            <li key={x.version}><button onClick={() => setSel(x.version)} className={cls('w-full rounded-lg px-3 py-2 text-left text-sm', sel === x.version ? 'bg-royal-50 text-royal-800' : 'hover:bg-slate-50')}><b>v{x.version}</b> {i === 0 && <span className="text-[10px] font-bold text-emerald-600">VIGENTE</span>}<span className="block text-xs text-ink-muted">{fmtDateTime(x.at)} · {x.by}</span><span className="block text-xs">{x.reason}</span></button></li>
          ))}
        </ul>
      </Card>
      <div>
        {v ? (
          <>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              {prev ? <p className="text-xs text-ink-soft">Diferenças para v{prev.version}: {diff.length ? diff.map((k) => <span key={k} className="mr-2 rounded bg-sun-100 px-1.5 font-semibold text-amber-800">{k}</span>) : 'nenhuma'}</p> : <span />}
              <Button size="sm" variant="outline" icon={Printer} onClick={() => window.print()}>Imprimir / salvar PDF</Button>
            </div>
            <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-soft"><OpDocument op={op} version={v} current={v.version === op.docVersions.at(-1)?.version} /></div>
          </>
        ) : <Card><EmptyState icon={FileText} title="Nenhum documento gerado" description="Gere a primeira versão da OP." /></Card>}
      </div>
    </div>
  );
}

/* ---------------- Histórico e ocorrências ---------------- */

function HistoryTab({ op }: { op: ProductionOrder }) {
  return (
    <Card>
      <div className="-mx-5 overflow-x-auto">
        <table className="w-full min-w-[760px] text-sm">
          <thead><tr className="border-b border-slate-100 text-left text-[11px] uppercase text-ink-muted [&>th]:px-5 [&>th]:py-2"><th>Data/hora</th><th>Usuário</th><th>Evento</th><th>Campo</th><th>Anterior</th><th>Novo</th><th>Motivo</th></tr></thead>
          <tbody className="divide-y divide-slate-50">{[...op.history].reverse().map((h, i) => <tr key={i} className="[&>td]:px-5 [&>td]:py-2 align-top"><td className="whitespace-nowrap text-ink-soft">{fmtDateTime(h.at)}</td><td className="whitespace-nowrap">{h.by}</td><td>{h.text}</td><td className="text-xs">{h.field ?? ''}</td><td className="text-xs text-ink-muted">{h.from ?? ''}</td><td className="text-xs font-semibold">{h.to ?? ''}</td><td className="text-xs">{h.reason?.startsWith('req-') ? '' : h.reason ?? ''}</td></tr>)}</tbody>
        </table>
      </div>
    </Card>
  );
}

function OccurrenceTab({ op }: { op: ProductionOrder }) {
  const { api } = useStore();
  const user = useCurrentUser();
  const toast = useToast();
  const [f, setF] = useState({ type: 'Retrabalho' as 'Retrabalho' | 'Reimpressão' | 'Falta de material' | 'Atraso', reason: '', extraSheets: '0', newPlates: '0' });
  const [key, setKey] = useState(rid());
  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
      <Card>
        <CardHeader title="Ocorrências" subtitle="Retrabalho, reimpressão, falta de material ou atraso — vinculadas à OP" />
        {op.occurrences.length ? <ul className="space-y-2">{op.occurrences.map((o) => <li key={o.id} className="rounded-xl border border-slate-100 p-3 text-sm"><b>{o.type}</b> — {o.reason}<span className="block text-xs text-ink-muted">{fmtDateTime(o.at)} · {o.by} · nova tiragem {o.extraSheets} folhas{canSeeMoney(user.role) && ` · chapas ${money(o.extraCost)}`}</span></li>)}</ul> : <p className="text-sm text-ink-soft">Nenhuma ocorrência.</p>}
      </Card>
      {['admin', 'producao'].includes(user.role) && op.status !== 'Cancelada' && (
        <Card>
          <CardHeader title="Abrir ocorrência" />
          <div className="grid gap-3">
            <Field label="Tipo"><Select aria-label="Tipo de ocorrência" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value as 'Retrabalho' })}>{['Retrabalho', 'Reimpressão', 'Falta de material', 'Atraso'].map((x) => <option key={x}>{x}</option>)}</Select></Field>
            <Field label="Motivo" required><Textarea aria-label="Motivo da ocorrência" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></Field>
            <Field label="Nova tiragem (folhas)"><Input type="number" aria-label="Folhas extras" value={f.extraSheets} onChange={(e) => setF({ ...f, extraSheets: e.target.value })} /></Field>
            <Field label="Chapas refeitas"><Input type="number" aria-label="Chapas refeitas" value={f.newPlates} onChange={(e) => setF({ ...f, newPlates: e.target.value })} /></Field>
            <Button onClick={() => attempt(() => api.addOpOccurrence(op.id, { type: f.type, reason: f.reason, extraSheets: Number(f.extraSheets), newPlates: Number(f.newPlates) }, key), (m) => toast.error('Erro', m)) && (toast.success('Ocorrência registrada'), setKey(rid()), setF({ ...f, reason: '', extraSheets: '0', newPlates: '0' }))}>Registrar ocorrência</Button>
          </div>
        </Card>
      )}
    </div>
  );
}

