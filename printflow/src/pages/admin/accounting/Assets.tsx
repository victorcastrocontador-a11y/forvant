import { useMemo, useState } from 'react';
import { Archive, Calculator, Eye, Paperclip, Pencil, Plus, RefreshCcw } from 'lucide-react';
import type { Asset, AssetCategory } from '../../../types';
import { attempt, useStore } from '../../../store/StoreContext';
import { Button, Card, CardHeader, Drawer, EmptyState, Field, IconButton, Input, Modal, PageHeader, Select, Table, Textarea } from '../../../components/ui';
import { monthLabel } from '../../../components/admin/AccountingUi';
import { useToast } from '../../../components/Toast';
import { accumulatedOf, depreciableAssets, depreciationStart, isLocked, monthEnd, monthlyDepreciation, round2, ym } from '../../../lib/accounting';
import { cls, fmtDate, isoDate, money, today } from '../../../lib/format';

const CATS: AssetCategory[] = ['Máquinas e equipamentos', 'Móveis e utensílios', 'Computadores e periféricos', 'Veículos'];

export default function Assets() {
  const { db, api } = useStore();
  const toast = useToast();
  const cur = ym(today());
  const [month, setMonth] = useState(cur);
  const [edit, setEdit] = useState<{ a: Asset; payment: 'banco' | 'fornecedor' } | null>(null);
  const [dispose, setDispose] = useState<Asset | null>(null);
  const [disp, setDisp] = useState({ date: isoDate(today()), reason: '' });
  const [view, setView] = useState<Asset | null>(null);
  const [reproc, setReproc] = useState('');
  const [showReproc, setShowReproc] = useState(false);

  const rows = useMemo(() => db.assets.map((a) => {
    const acc = accumulatedOf(db, a.id);
    return { a, acc, book: round2(a.value - acc), done: acc >= a.value - a.residual - 0.01 };
  }), [db]);
  const months = Array.from({ length: 14 }, (_, i) => { const d = new Date(today().getFullYear(), today().getMonth() - i, 1); return ym(d); });
  const preview = depreciableAssets(db, month);
  const ran = db.depreciationRuns[month];
  const total = (k: 'value' | 'acc' | 'book') => rows.filter((r) => !r.a.disposedAt).reduce((s, r) => s + (k === 'value' ? r.a.value : r[k]), 0);

  const blank = (): Asset => ({ id: '', code: '', description: '', category: 'Máquinas e equipamentos', acquiredAt: isoDate(today()), document: '', supplier: '', value: 0, residual: 0, lifeMonths: 60, method: 'linear', costCenter: 'Produção', responsible: '', attachments: [] });

  const save = () => {
    if (!edit) return;
    const a = edit.a;
    if (a.description.trim().length < 3 || !(a.value > 0) || a.lifeMonths < 1 || a.residual < 0 || a.residual >= a.value) return toast.error('Revise os dados do bem', 'Descrição, valor > 0, vida útil ≥ 1 mês e residual menor que o valor.');
    if (attempt(() => api.saveAsset(a, edit.payment), (m) => toast.error('Não foi possível salvar', m))) {
      toast.success(a.id ? 'Bem atualizado' : 'Bem cadastrado', a.id ? undefined : 'Lançamento de aquisição gerado.');
      setEdit(null);
    }
  };

  const schedule = (a: Asset) => {
    const out: { m: string; amount: number; acc: number; book: number; posted: boolean }[] = [];
    let acc = 0;
    const start = depreciationStart(a);
    const d = new Date(Number(start.slice(0, 4)), Number(start.slice(5, 7)) - 1, 1);
    for (let i = 0; i < a.lifeMonths && i < 240; i++) {
      const m = ym(new Date(d.getFullYear(), d.getMonth() + i, 1));
      if (a.disposedAt && m > ym(a.disposedAt)) break;
      const amount = round2(Math.min(monthlyDepreciation(a), a.value - a.residual - acc));
      if (amount <= 0) break;
      acc = round2(acc + amount);
      out.push({ m, amount, acc, book: round2(a.value - acc), posted: !!db.depreciationRuns[m] });
    }
    return out;
  };

  return (
    <div>
      <PageHeader title="Patrimônio e depreciação" subtitle="Ativo imobilizado, depreciação linear mensal e baixas — tudo com lançamento contábil." crumbs={[{ label: 'Contabilidade' }, { label: 'Patrimônio' }]} actions={<Button icon={Plus} onClick={() => setEdit({ a: blank(), payment: 'fornecedor' })}>Novo bem</Button>} />

      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <Card><p className="text-xs text-ink-muted">Custo de aquisição (ativos)</p><p className="text-2xl font-extrabold">{money(total('value'))}</p></Card>
        <Card><p className="text-xs text-ink-muted">Depreciação acumulada</p><p className="text-2xl font-extrabold text-magenta-600">{money(total('acc'))}</p></Card>
        <Card><p className="text-xs text-ink-muted">Valor contábil líquido</p><p className="text-2xl font-extrabold text-royal-700">{money(total('book'))}</p></Card>
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <Card>
          <Table head={<><th>Bem</th><th>Categoria</th><th>Aquisição</th><th className="text-right">Valor</th><th className="text-right">Deprec. acum.</th><th className="text-right">Valor contábil</th><th>Situação</th><th /></>} empty={!rows.length && <EmptyState title="Nenhum bem cadastrado" />}>
            {rows.map(({ a, acc, book, done }) => (
              <tr key={a.id} className={a.disposedAt ? 'opacity-60' : ''}>
                <td><p className="font-semibold">{a.description}</p><p className="text-xs text-ink-muted">{a.code} · {a.costCenter} · {a.responsible}</p></td>
                <td className="text-ink-soft">{a.category}</td>
                <td className="whitespace-nowrap text-ink-soft">{fmtDate(a.acquiredAt)}</td>
                <td className="text-right tabular-nums">{money(a.value)}</td>
                <td className="text-right tabular-nums text-magenta-600">{money(acc)}</td>
                <td className="text-right font-semibold tabular-nums">{money(book)}</td>
                <td>{a.disposedAt ? <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold">Baixado</span> : done ? <span className="rounded-md bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700">Totalmente depreciado</span> : <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">Em uso · {money(monthlyDepreciation(a))}/mês</span>}</td>
                <td>
                  <div className="flex justify-end gap-1">
                    <IconButton icon={Eye} label="Cronograma" onClick={() => setView(a)} />
                    {!a.disposedAt && <IconButton icon={Pencil} label="Editar" onClick={() => setEdit({ a: { ...a }, payment: 'fornecedor' })} />}
                    {!a.disposedAt && <IconButton icon={Archive} label="Baixar bem" onClick={() => { setDisp({ date: isoDate(today()), reason: '' }); setDispose(a); }} />}
                  </div>
                </td>
              </tr>
            ))}
          </Table>
        </Card>

        <Card>
          <CardHeader title="Depreciação mensal" subtitle="Gera um lançamento por mês (D Depreciação · C Depreciação acumulada)" icon={Calculator} iconClass="bg-grape-50 text-grape-600" />
          <Select value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Mês">{months.map((m) => <option key={m} value={m}>{monthLabel(m)}{db.depreciationRuns[m] ? ' ✓' : ''}</option>)}</Select>
          <div className="mt-4 space-y-1.5 text-sm">
            {preview.length ? preview.map(({ a, amount }) => <div key={a.id} className="flex justify-between gap-2"><span className="truncate text-ink-soft">{a.code} {a.description}</span><b className="tabular-nums">{money(amount)}</b></div>) : <p className="text-sm text-ink-muted">{ran ? 'Depreciação já lançada para este mês.' : 'Nenhum bem a depreciar neste mês.'}</p>}
            {preview.length > 0 && <div className="flex justify-between border-t border-dashed pt-2 font-bold"><span>Total</span><span>{money(preview.reduce((s, x) => s + x.amount, 0))}</span></div>}
          </div>
          {ran ? (
            <div className="mt-4 space-y-2">
              <p className="rounded-xl bg-emerald-50 p-3 text-xs text-emerald-800">Calculada — lançamento nº {db.journal.find((e) => e.id === ran)?.number}.</p>
              <Button variant="outline" icon={RefreshCcw} className="w-full" disabled={isLocked(db, monthEnd(month))} onClick={() => { setReproc(''); setShowReproc(true); }}>Reprocessar</Button>
            </div>
          ) : (
            <Button className="mt-4 w-full" icon={Calculator} disabled={!preview.length || isLocked(db, monthEnd(month))} onClick={() => attempt(() => api.runDepreciation(month), (m) => toast.error('Não foi possível calcular', m)) && toast.success('Depreciação lançada', monthLabel(month))}>Calcular depreciação de {monthLabel(month)}</Button>
          )}
          {isLocked(db, monthEnd(month)) && <p className="mt-2 text-xs text-ink-muted">Período fechado: reabra em Fechamento para reprocessar.</p>}
          <p className="mt-4 text-[11px] text-ink-muted">Método linear: (valor − residual) ÷ vida útil, a partir do mês seguinte à aquisição. Método, vida útil e residual devem ser validados pelo contador.</p>
        </Card>
      </div>

      <Modal open={!!edit} onClose={() => setEdit(null)} size="lg" title={edit?.a.id ? `Editar ${edit.a.code}` : 'Novo bem patrimonial'} footer={<><Button variant="outline" onClick={() => setEdit(null)}>Cancelar</Button><Button onClick={save}>Salvar</Button></>}>
        {edit && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Descrição" required className="sm:col-span-2"><Input value={edit.a.description} onChange={(e) => setEdit({ ...edit, a: { ...edit.a, description: e.target.value } })} /></Field>
            <Field label="Categoria"><Select value={edit.a.category} disabled={!!edit.a.id} onChange={(e) => setEdit({ ...edit, a: { ...edit.a, category: e.target.value as AssetCategory } })}>{CATS.map((c) => <option key={c}>{c}</option>)}</Select></Field>
            <Field label="Data de aquisição"><Input type="date" value={edit.a.acquiredAt} disabled={!!edit.a.id} onChange={(e) => setEdit({ ...edit, a: { ...edit.a, acquiredAt: e.target.value } })} /></Field>
            <Field label="Fornecedor"><Input value={edit.a.supplier} disabled={!!edit.a.id} onChange={(e) => setEdit({ ...edit, a: { ...edit.a, supplier: e.target.value } })} /></Field>
            <Field label="Documento de aquisição"><Input value={edit.a.document} disabled={!!edit.a.id} onChange={(e) => setEdit({ ...edit, a: { ...edit.a, document: e.target.value } })} placeholder="NF-e nº" /></Field>
            <Field label="Valor de aquisição (R$)" required><Input type="number" step="0.01" value={edit.a.value || ''} disabled={!!edit.a.id} onChange={(e) => setEdit({ ...edit, a: { ...edit.a, value: Number(e.target.value) } })} /></Field>
            <Field label="Valor residual (R$)"><Input type="number" step="0.01" value={edit.a.residual} onChange={(e) => setEdit({ ...edit, a: { ...edit.a, residual: Number(e.target.value) } })} /></Field>
            <Field label="Vida útil (meses)" hint={edit.a.value ? `${money(round2((edit.a.value - edit.a.residual) / Math.max(1, edit.a.lifeMonths)))} por mês` : undefined}><Input type="number" value={edit.a.lifeMonths} onChange={(e) => setEdit({ ...edit, a: { ...edit.a, lifeMonths: Number(e.target.value) } })} /></Field>
            <Field label="Método"><Select value="linear" disabled><option value="linear">Linear (cotas constantes)</option></Select></Field>
            <Field label="Centro de custo / localização"><Select value={edit.a.costCenter} onChange={(e) => setEdit({ ...edit, a: { ...edit.a, costCenter: e.target.value } })}>{db.settings.costCenters.map((c) => <option key={c}>{c}</option>)}</Select></Field>
            <Field label="Responsável"><Input value={edit.a.responsible} onChange={(e) => setEdit({ ...edit, a: { ...edit.a, responsible: e.target.value } })} /></Field>
            {!edit.a.id && (
              <Field label="Pagamento" className="sm:col-span-2">
                <Select value={edit.payment} onChange={(e) => setEdit({ ...edit, payment: e.target.value as 'banco' | 'fornecedor' })}>
                  <option value="fornecedor">A prazo — gera conta a pagar (D Imobilizado · C Fornecedores)</option>
                  <option value="banco">À vista — débito em conta (D Imobilizado · C Banco)</option>
                </Select>
              </Field>
            )}
            <Field label="Comprovantes" className="sm:col-span-2">
              <label className="flex cursor-pointer items-center gap-2 rounded-xl border-2 border-dashed border-slate-200 p-3 text-sm hover:border-royal-300">
                <Paperclip className="h-4 w-4 text-royal-600" /> {edit.a.attachments?.length ? edit.a.attachments.join(', ') : 'Anexar nota fiscal ou fotos (simulado)'}
                <input type="file" multiple className="sr-only" onChange={(e) => setEdit({ ...edit, a: { ...edit.a, attachments: [...(edit.a.attachments ?? []), ...Array.from(e.target.files ?? []).map((f) => f.name)] } })} />
              </label>
            </Field>
            {edit.a.id && <p className="text-xs text-ink-muted sm:col-span-2">Valor, data e categoria não mudam após o cadastro (já contabilizados). Alterar vida útil ou residual vale para os próximos meses — use "Reprocessar" para recalcular um mês já lançado.</p>}
          </div>
        )}
      </Modal>

      <Modal open={!!dispose} onClose={() => setDispose(null)} size="sm" title={`Baixar ${dispose?.code}`} subtitle={dispose?.description} footer={<><Button variant="outline" onClick={() => setDispose(null)}>Voltar</Button><Button variant="danger" onClick={() => dispose && attempt(() => api.disposeAsset(dispose.id, disp.date, disp.reason), (m) => toast.error('Erro', m)) && (toast.success('Bem baixado', 'Depreciação encerrada e lançamento de baixa gerado.'), setDispose(null))}>Confirmar baixa</Button></>}>
        <div className="space-y-3">
          <Field label="Data da baixa"><Input type="date" value={disp.date} onChange={(e) => setDisp({ ...disp, date: e.target.value })} /></Field>
          <Field label="Motivo" required><Textarea value={disp.reason} onChange={(e) => setDisp({ ...disp, reason: e.target.value })} placeholder="Venda, sucata, furto, obsolescência…" /></Field>
          {dispose && <p className="rounded-xl bg-slate-50 p-3 text-xs text-ink-soft">Valor contábil a baixar: <b>{money(round2(dispose.value - accumulatedOf(db, dispose.id, disp.date)))}</b> — lançado como perda na baixa de ativos.</p>}
        </div>
      </Modal>

      <Modal open={showReproc} onClose={() => setShowReproc(false)} size="sm" title={`Reprocessar ${monthLabel(month)}`} subtitle="O lançamento atual é estornado e um novo é gerado." footer={<><Button variant="outline" onClick={() => setShowReproc(false)}>Voltar</Button><Button onClick={() => attempt(() => api.reprocessDepreciation(month, reproc), (m) => toast.error('Erro', m)) && (toast.success('Depreciação reprocessada'), setShowReproc(false))}>Reprocessar</Button></>}>
        <Field label="Motivo" required><Textarea value={reproc} onChange={(e) => setReproc(e.target.value)} placeholder="Ex.: vida útil revisada pelo contador" /></Field>
      </Modal>

      <Drawer open={!!view} onClose={() => setView(null)} title={view ? `${view.code} — ${view.description}` : ''} subtitle={view ? `${money(view.value)} · residual ${money(view.residual)} · ${view.lifeMonths} meses · início ${monthLabel(depreciationStart(view))}` : ''}>
        {view && (
          <div className="space-y-4">
            {view.disposedAt && <p className="rounded-xl bg-slate-100 p-3 text-sm">Baixado em {fmtDate(view.disposedAt)} — {view.disposalReason}</p>}
            <Card padded={false} className="overflow-hidden">
              <table className="w-full text-sm">
                <thead><tr className="bg-slate-50 text-left text-[11px] uppercase text-ink-muted [&>th]:px-4 [&>th]:py-2"><th>Mês</th><th className="text-right">Depreciação</th><th className="text-right">Acumulada</th><th className="text-right">Valor contábil</th><th /></tr></thead>
                <tbody className="divide-y divide-slate-50">
                  {schedule(view).map((r) => (
                    <tr key={r.m} className={cls('[&>td]:px-4 [&>td]:py-1.5', r.m === ym(today()) && 'bg-royal-50/60')}>
                      <td>{monthLabel(r.m)}</td><td className="text-right tabular-nums">{money(r.amount)}</td><td className="text-right tabular-nums">{money(r.acc)}</td><td className="text-right tabular-nums">{money(r.book)}</td>
                      <td className="text-right text-[11px]">{r.posted ? <span className="text-emerald-600">lançado</span> : <span className="text-ink-muted">previsto</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          </div>
        )}
      </Drawer>
    </div>
  );
}
