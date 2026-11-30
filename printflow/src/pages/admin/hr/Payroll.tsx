import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, ArrowRight, BookOpen, CheckCircle2, FileSpreadsheet, FileUp, Lock, RotateCcw, Save, Settings2, ThumbsDown, ThumbsUp, Trash2, Upload, XCircle } from 'lucide-react';
import type { PayrollConfig, PayrollField, PayrollImport, PayrollRow } from '../../../types';
import { attempt, canApprovePayroll, canImportPayroll, canSeeMoney, useCurrentUser, useStore } from '../../../store/StoreContext';
import { Button, Card, CardHeader, Drawer, EmptyState, Field, IconButton, Input, Modal, PageHeader, Select, Table, Tabs, Textarea, Toggle } from '../../../components/ui';
import { AccountSelect, accountLabel, monthLabel } from '../../../components/admin/AccountingUi';
import { useToast } from '../../../components/Toast';
import { buildRows, headerSignature, parseCsv, PAYROLL_FIELDS, payrollLines, sampleCsv, STATUS_STYLE, suggestMapping } from '../../../lib/payroll';
import { downloadCsv } from '../../../lib/csv';
import { round2 } from '../../../lib/accounting';
import { cls, fmtDateTime, money } from '../../../lib/format';

const ym = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

function Status({ s }: { s: string }) {
  return <span className={cls('inline-flex whitespace-nowrap rounded-md px-2 py-0.5 text-[11px] font-semibold', STATUS_STYLE[s])}>{s}</span>;
}

/* ---------------- Assistente de importação ---------------- */

function ImportWizard({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: (id: string) => void }) {
  const { db, api } = useStore();
  const toast = useToast();
  const now = new Date();
  const [step, setStep] = useState(0);
  const [competence, setCompetence] = useState(ym(new Date(now.getFullYear(), now.getMonth() - 1, 1)));
  const [office, setOffice] = useState(db.payrollConfig.offices[0] ?? '');
  const [fileName, setFileName] = useState('');
  const [content, setContent] = useState('');
  const [mapping, setMapping] = useState<Partial<Record<PayrollField, string>>>({});
  const [layoutName, setLayoutName] = useState<string | undefined>();
  const [saveLayout, setSaveLayout] = useState('');
  const [informed, setInformed] = useState('');
  const [justification, setJustification] = useState('');

  const parsed = useMemo(() => (content ? parseCsv(content) : { headers: [], rows: [] }), [content]);
  const preview = useMemo(() => (content ? buildRows(parsed, mapping, { competence, employees: db.employees, departments: db.settings.departments, tolerance: db.payrollConfig.tolerance }) : null), [parsed, mapping, competence, db, content]);
  const existing = db.payrollImports.find((x) => x.competence === competence && ['Aguardando aprovação', 'Importado', 'Contabilizado'].includes(x.status));
  const informedNum = informed ? Number(informed.replace(/\./g, '').replace(',', '.')) : undefined;
  const diff = preview && informedNum !== undefined && Number.isFinite(informedNum) ? round2(preview.totals.expected - informedNum) : undefined;

  const reset = () => {
    setStep(0);
    setFileName('');
    setContent('');
    setMapping({});
    setLayoutName(undefined);
    setSaveLayout('');
    setInformed('');
    setJustification('');
  };

  const load = (name: string, text: string) => {
    setFileName(name);
    setContent(text);
    const p = parseCsv(text);
    const sig = headerSignature(p.headers);
    const lay = db.payrollConfig.layouts.find((l) => l.signature === sig || headerSignature(Object.values(l.mapping) as string[]) === sig || Object.values(l.mapping).every((h) => p.headers.includes(h as string)));
    if (lay) {
      setMapping(lay.mapping);
      setLayoutName(lay.name);
      toast.info(`Layout "${lay.name}" aplicado`, 'Confira o mapeamento.');
    } else {
      setMapping(suggestMapping(p.headers));
      setLayoutName(undefined);
      setSaveLayout(`Layout ${office || 'escritório'}`);
    }
  };

  const onFile = (f?: File) => {
    if (!f) return;
    if (!/\.(csv|txt)$/i.test(f.name)) return toast.error('Formato não suportado nesta demo', 'Envie CSV. XLSX exige leitura no servidor (ver README).');
    if (f.size > 5 * 1024 * 1024) return toast.error('Arquivo acima de 5 MB');
    const r = new FileReader();
    r.onload = () => load(f.name, String(r.result));
    r.readAsText(f, 'utf-8');
  };

  const confirm = () => {
    let id = '';
    const ok = attempt(() => {
      const imp = api.receivePayroll({ competence, fileName, content, office, mapping, layoutName, saveLayoutName: layoutName ? undefined : saveLayout.trim() || undefined, informedTotal: informedNum, justification: justification || undefined });
      id = imp.id;
      toast[imp.status === 'Com inconsistências' ? 'error' : 'success'](imp.status === 'Com inconsistências' ? 'Arquivo importado com inconsistências' : 'Folha pronta para aprovação', `${imp.totals.employees} colaborador(es) · ${imp.errors.length} erro(s)`);
    }, (m) => toast.error('Importação recusada', m));
    if (ok) {
      reset();
      onClose();
      onDone(id);
    }
  };

  const steps = ['Arquivo', 'Mapeamento', 'Validação'];
  return (
    <Modal
      open={open}
      onClose={() => { reset(); onClose(); }}
      size="xl"
      title="Importar resumo da folha"
      subtitle="O arquivo é validado antes de qualquer lançamento contábil."
      footer={
        <>
          {step > 0 && <Button variant="ghost" icon={ArrowLeft} onClick={() => setStep(step - 1)}>Voltar</Button>}
          {step < 2 ? (
            <Button icon={ArrowRight} disabled={step === 0 ? !content || !office : !preview} onClick={() => setStep(step + 1)}>Continuar</Button>
          ) : (
            <Button icon={Upload} onClick={confirm} disabled={!!existing && justification.trim().length < 10}>Importar arquivo</Button>
          )}
        </>
      }
    >
      <ol className="mb-5 flex gap-2">
        {steps.map((s, i) => (
          <li key={s} className={cls('flex-1 rounded-xl px-3 py-2 text-xs font-bold', i === step ? 'bg-royal-600 text-white' : i < step ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-ink-muted')}>{i + 1}. {s}</li>
        ))}
      </ol>

      {step === 0 && (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Competência" required><Input type="month" value={competence} onChange={(e) => setCompetence(e.target.value)} /></Field>
            <Field label="Escritório / origem" required className="sm:col-span-2">
              <Input list="offices" value={office} onChange={(e) => setOffice(e.target.value)} />
              <datalist id="offices">{db.payrollConfig.offices.map((o) => <option key={o} value={o} />)}</datalist>
            </Field>
          </div>
          {existing && (
            <p className="flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> Já existe folha <b>{existing.status.toLowerCase()}</b> para {monthLabel(competence)}. Uma nova importação exigirá justificativa e autorização da Contabilidade.
            </p>
          )}
          <label className="flex cursor-pointer flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-slate-300 p-8 text-center hover:border-royal-400">
            <FileUp className="h-8 w-8 text-royal-600" />
            <span className="text-sm font-semibold">{fileName || 'Selecionar arquivo CSV do escritório'}</span>
            <span className="text-xs text-ink-muted">Separador ; ou , · decimal com vírgula · até 5 MB</span>
            <input type="file" accept=".csv,.txt" className="sr-only" onChange={(e) => onFile(e.target.files?.[0])} />
          </label>
          <div className="flex flex-wrap gap-2 text-xs">
            <span className="text-ink-muted">Sem arquivo à mão?</span>
            <button className="font-semibold text-royal-600 hover:underline" onClick={() => load(`resumo-folha-${competence}.csv`, sampleCsv(db.employees, competence, 'ok'))}>Usar exemplo válido</button>
            <span className="text-ink-muted">·</span>
            <button className="font-semibold text-rose-600 hover:underline" onClick={() => load(`resumo-folha-${competence}-com-erros.csv`, sampleCsv(db.employees, competence, 'erro'))}>Usar exemplo com erros</button>
            <span className="text-ink-muted">·</span>
            <button className="font-semibold text-ink-soft hover:underline" onClick={() => { const csv = sampleCsv(db.employees, competence); downloadCsv(`modelo-folha-${competence}.csv`, csv.split('\n').map((l) => l.split(';'))); }}>Baixar modelo</button>
          </div>
          {content && <p className="text-xs text-ink-soft">{parsed.rows.length} linha(s) · {parsed.headers.length} coluna(s): {parsed.headers.join(' · ')}</p>}
        </div>
      )}

      {step === 1 && (
        <div className="space-y-4">
          <p className="text-sm text-ink-soft">{layoutName ? <>Layout salvo <b>{layoutName}</b> aplicado automaticamente.</> : 'Primeira importação deste layout: associe as colunas do arquivo aos campos do sistema.'}</p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {PAYROLL_FIELDS.map((f) => (
              <Field key={f.key} label={f.label}>
                <Select value={mapping[f.key] ?? ''} onChange={(e) => setMapping({ ...mapping, [f.key]: e.target.value || undefined })} className={mapping[f.key] ? 'border-emerald-300' : ''}>
                  <option value="">— não usar —</option>
                  {parsed.headers.map((h) => <option key={h} value={h}>{h}</option>)}
                </Select>
              </Field>
            ))}
          </div>
          {!layoutName && (
            <Field label="Salvar este layout para as próximas competências" hint="Deixe em branco para não salvar">
              <Input value={saveLayout} onChange={(e) => setSaveLayout(e.target.value)} />
            </Field>
          )}
        </div>
      )}

      {step === 2 && preview && (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {[
              ['Colaboradores', String(preview.totals.employees)],
              ['Total bruto', money(preview.totals.gross)],
              ['Descontos', money(preview.totals.deductions)],
              ['Encargos', money(preview.totals.charges)],
              ['Provisões', money(preview.totals.provisions)],
              ['Líquido', money(preview.totals.net)],
            ].map(([l, v]) => <div key={l} className="rounded-xl bg-slate-50 p-3"><p className="text-[11px] text-ink-muted">{l}</p><p className="font-extrabold tabular-nums">{v}</p></div>)}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-slate-100 p-3 text-sm">
              <p className="text-xs text-ink-muted">Conferência: bruto − descontos + encargos + provisões</p>
              <p className="text-lg font-extrabold">{money(preview.totals.expected)}</p>
            </div>
            <Field label="Total informado pelo escritório (opcional)" hint={diff !== undefined ? (Math.abs(diff) <= db.payrollConfig.tolerance ? '✓ confere' : `Diferença de ${money(diff)}`) : 'Para validar contra o total do relatório do escritório'}>
              <Input value={informed} onChange={(e) => setInformed(e.target.value)} placeholder="Ex.: 22.264,76" invalid={diff !== undefined && Math.abs(diff) > db.payrollConfig.tolerance} />
            </Field>
          </div>
          {preview.errors.length ? (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3">
              <p className="mb-1 flex items-center gap-2 text-sm font-bold text-rose-700"><XCircle className="h-4 w-4" /> {preview.errors.length} linha(s) com erro — a folha ficará "Com inconsistências" e não poderá ser aprovada</p>
              <ul className="max-h-32 overflow-auto text-xs text-rose-700">{preview.errors.map((e, i) => <li key={i}>{e.line ? `Linha ${e.line}: ` : ''}{e.message}</li>)}</ul>
            </div>
          ) : (
            <p className="flex items-center gap-2 rounded-xl bg-emerald-50 p-3 text-sm font-semibold text-emerald-700"><CheckCircle2 className="h-4 w-4" /> Nenhuma inconsistência encontrada nas linhas.</p>
          )}
          {existing && (
            <Field label="Justificativa para nova folha da mesma competência" required hint="Exige perfil Contabilidade ou Administrador. Fica no histórico e na auditoria.">
              <Textarea value={justification} onChange={(e) => setJustification(e.target.value)} placeholder="Ex.: complemento de horas extras enviado pelo escritório" />
            </Field>
          )}
          <RowsTable rows={preview.rows} errors={preview.errors} />
        </div>
      )}
    </Modal>
  );
}

function RowsTable({ rows, errors = [] }: { rows: PayrollRow[]; errors?: { line: number }[] }) {
  const bad = new Set(errors.map((e) => e.line));
  return (
    <div className="max-h-72 overflow-auto rounded-xl border border-slate-100">
      <table className="w-full min-w-[860px] text-xs">
        <thead className="sticky top-0 bg-slate-50 text-left uppercase text-ink-muted"><tr className="[&>th]:px-3 [&>th]:py-2"><th>Linha</th><th>Colaborador</th><th>Depto</th><th>CC</th><th className="text-right">Bruto</th><th className="text-right">Descontos</th><th className="text-right">Encargos</th><th className="text-right">Benefícios</th><th className="text-right">Provisões</th><th className="text-right">Líquido</th></tr></thead>
        <tbody className="divide-y divide-slate-50">
          {rows.map((r) => (
            <tr key={r.line} className={cls('[&>td]:px-3 [&>td]:py-1.5', bad.has(r.line) && 'bg-rose-50 text-rose-700')}>
              <td>{r.line}</td><td className="whitespace-nowrap">{r.code} {r.name}</td><td>{r.department}</td><td>{r.costCenter}</td>
              {(['gross', 'deductions', 'charges', 'benefits', 'provisions', 'net'] as const).map((k) => <td key={k} className="text-right tabular-nums">{money(r[k])}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ---------------- Detalhe da folha ---------------- */

function PayrollDetail({ imp, onClose }: { imp: PayrollImport | undefined; onClose: () => void }) {
  const { db, api } = useStore();
  const user = useCurrentUser();
  const toast = useToast();
  const approver = canApprovePayroll(user.role);
  const [reason, setReason] = useState('');
  const [ask, setAsk] = useState<null | 'reject' | 'reverse'>(null);
  if (!imp) return null;
  const entry = db.journal.find((e) => e.id === imp.entryId);
  const rev = imp.reversal?.entryId ? db.journal.find((e) => e.id === imp.reversal!.entryId) : undefined;
  const payables = db.payables.filter((p) => p.payrollImportId === imp.id);
  const prev = imp.supersedes ? db.payrollImports.find((x) => x.id === imp.supersedes) : undefined;
  const cfg = db.payrollConfig;
  const sumAcc = (codes: string[], side: 'debit' | 'credit') => round2((entry?.lines ?? []).filter((l) => codes.includes(l.account)).reduce((a, l) => a + l[side], 0));
  const compare = [
    ['Salários e verbas (bruto)', imp.totals.gross, sumAcc([cfg.debit.salaries.productive, cfg.debit.salaries.admin], 'debit')],
    ['Encargos da empresa', imp.totals.charges, sumAcc([cfg.debit.charges.productive, cfg.debit.charges.admin], 'debit')],
    ['Benefícios', imp.totals.benefits, sumAcc([cfg.debit.benefits], 'debit')],
    ['Provisões', imp.totals.provisions, sumAcc([cfg.debit.provisions], 'debit')],
    ['Salários líquidos a pagar', imp.totals.net, sumAcc([cfg.credit.net], 'credit')],
    ['Retenções (descontos)', imp.totals.deductions, sumAcc([cfg.credit.withholdings], 'credit')],
  ] as const;
  const preview = !entry ? payrollLines(imp, cfg, db.settings.departments) : null;

  const act = (fn: () => void, ok: string) => attempt(fn, (m) => toast.error('Ação não permitida', m)) && toast.success(ok);

  return (
    <Drawer
      open
      onClose={onClose}
      title={`Folha ${monthLabel(imp.competence)}`}
      subtitle={<span className="flex flex-wrap items-center gap-2"><Status s={imp.status} /> {imp.fileName} · {imp.office}</span>}
      footer={
        <>
          {imp.status === 'Aguardando aprovação' && approver && (
            <>
              <Button variant="outline" icon={ThumbsDown} className="text-rose-600" onClick={() => { setReason(''); setAsk('reject'); }}>Reprovar</Button>
              <Button icon={ThumbsUp} onClick={() => act(() => api.approvePayroll(imp.id), 'Folha aprovada')}>Aprovar</Button>
            </>
          )}
          {imp.status === 'Importado' && approver && <Button variant="gradient" icon={BookOpen} onClick={() => act(() => api.postPayrollImport(imp.id), 'Folha contabilizada — lote gerado')}>Contabilizar</Button>}
          {imp.status === 'Contabilizado' && approver && <Button variant="outline" icon={RotateCcw} onClick={() => { setReason(''); setAsk('reverse'); }}>Estornar lote</Button>}
          {!approver && ['Aguardando aprovação', 'Importado'].includes(imp.status) && <span className="flex items-center gap-1.5 text-xs text-ink-muted"><Lock className="h-3.5 w-3.5" /> Aprovação e contabilização pela Contabilidade</span>}
        </>
      }
    >
      <div className="space-y-5">
        <div className="grid gap-3 sm:grid-cols-4">
          {[['Colaboradores', String(imp.totals.employees)], ['Total bruto', money(imp.totals.gross)], ['Descontos', money(imp.totals.deductions)], ['Encargos', money(imp.totals.charges)], ['Benefícios', money(imp.totals.benefits)], ['Provisões', money(imp.totals.provisions)], ['Total líquido', money(imp.totals.net)], ['Conferência', money(imp.totals.expected)]].map(([l, v]) => (
            <div key={l} className="rounded-xl bg-white p-3 shadow-soft"><p className="text-[11px] text-ink-muted">{l}</p><p className="font-extrabold tabular-nums">{v}</p></div>
          ))}
        </div>
        {imp.informedTotal !== undefined && <p className={cls('rounded-xl p-3 text-sm', Math.abs(imp.diff ?? 0) <= cfg.tolerance ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-700')}>Total informado pelo escritório: <b>{money(imp.informedTotal)}</b> · diferença {money(imp.diff ?? 0)}</p>}
        {imp.justification && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800"><b>Justificativa:</b> {imp.justification}{prev && <> — substitui <b>{prev.fileName}</b> ({prev.status})</>}</p>}
        {imp.errors.length > 0 && (
          <Card className="border-rose-200 p-4">
            <p className="mb-2 text-sm font-bold text-rose-700">Relatório de linhas com erro ({imp.errors.length})</p>
            <ul className="space-y-1 text-xs text-rose-700">{imp.errors.map((e, i) => <li key={i}>{e.line ? `Linha ${e.line}: ` : ''}{e.message}</li>)}</ul>
            <p className="mt-2 text-xs text-ink-muted">Correções são feitas por um novo arquivo do escritório — a folha não é editada diretamente.</p>
          </Card>
        )}

        <Card className="p-4">
          <p className="mb-2 text-sm font-bold">Resumo importado × lançamento contábil</p>
          {entry ? (
            <>
              <table className="w-full text-sm">
                <thead className="text-left text-[11px] uppercase text-ink-muted"><tr className="[&>th]:py-1"><th>Item</th><th className="text-right">Importado</th><th className="text-right">Lançado</th><th className="text-right">Diferença</th></tr></thead>
                <tbody className="divide-y divide-slate-50">
                  {compare.map(([l, a, b]) => <tr key={l} className="[&>td]:py-1.5"><td>{l}</td><td className="text-right tabular-nums">{money(a)}</td><td className="text-right tabular-nums">{money(b)}</td><td className={cls('text-right font-semibold tabular-nums', Math.abs(a - b) > 0.01 ? 'text-rose-600' : 'text-emerald-600')}>{Math.abs(a - b) > 0.01 ? money(a - b) : '✓'}</td></tr>)}
                </tbody>
              </table>
              <p className="mt-2 text-xs text-ink-muted">Lote <b>{imp.batchId}</b> · lançamento <Link to="/admin/lancamentos" className="font-semibold text-royal-600">nº {entry.number}</Link> ({entry.status}) · aprovado por {imp.approvedBy} · contabilizado em {fmtDateTime(imp.postedAt)} por {imp.postedBy}{rev && <> · estornado pelo nº {rev.number}</>}</p>
            </>
          ) : preview ? (
            <>
              <p className="mb-2 text-xs text-ink-muted">Prévia do lote (agrupado por {cfg.grouping === 'centroCusto' ? 'centro de custo' : cfg.grouping === 'colaborador' ? 'colaborador' : 'competência'}) — nada é lançado antes da aprovação.</p>
              <table className="w-full text-xs">
                <tbody className="divide-y divide-slate-50">{preview.map((l, i) => <tr key={i} className="[&>td]:py-1"><td className="w-6 font-bold text-ink-muted">{l.debit ? 'D' : 'C'}</td><td>{accountLabel(db.accounts, l.account)}{l.costCenter && <span className="ml-1 text-ink-muted">· {l.costCenter}</span>}</td><td className="text-right tabular-nums">{money(l.debit || l.credit)}</td></tr>)}</tbody>
              </table>
            </>
          ) : null}
        </Card>

        {payables.length > 0 && (
          <Card className="p-4">
            <p className="mb-2 text-sm font-bold">Compromissos financeiros gerados</p>
            <ul className="divide-y divide-slate-50 text-sm">{payables.map((p) => <li key={p.id} className="flex justify-between gap-2 py-1.5"><span>{p.code} · {p.description}<span className="block text-xs text-ink-muted">{p.supplier} · vence {p.dueDate.split('-').reverse().join('/')}</span></span><span className="text-right"><b>{money(p.amount)}</b><span className="block text-xs">{p.status}</span></span></li>)}</ul>
          </Card>
        )}

        <Card className="p-4">
          <p className="mb-2 text-sm font-bold">Detalhamento por colaborador</p>
          <RowsTable rows={imp.rows} errors={imp.errors} />
        </Card>

        <Card className="p-4">
          <p className="mb-3 text-sm font-bold">Histórico de estados</p>
          <ol className="relative space-y-3 border-l-2 border-slate-100 pl-5">
            {imp.log.map((l, i) => (
              <li key={i} className="relative">
                <span className="absolute -left-[27px] top-1 h-3 w-3 rounded-full bg-royal-600 ring-4 ring-white" />
                <p className="text-sm"><Status s={l.status} /> {l.note}</p>
                <p className="text-[11px] text-ink-muted">{fmtDateTime(l.at)} · {l.by}</p>
              </li>
            ))}
          </ol>
        </Card>
      </div>

      <Modal open={!!ask} onClose={() => setAsk(null)} size="sm" title={ask === 'reject' ? 'Reprovar folha' : 'Estornar lote da folha'} subtitle={ask === 'reverse' ? 'O lançamento original é mantido; um lançamento inverso é criado e os compromissos pendentes são cancelados.' : undefined}
        footer={<><Button variant="outline" onClick={() => setAsk(null)}>Voltar</Button><Button variant="danger" onClick={() => { const ok = attempt(() => (ask === 'reject' ? api.rejectPayroll(imp.id, reason) : api.reversePayroll(imp.id, reason)), (m) => toast.error('Não foi possível', m)); if (ok) { toast.success(ask === 'reject' ? 'Folha reprovada' : 'Lote estornado'); setAsk(null); } }}>{ask === 'reject' ? 'Reprovar' : 'Estornar'}</Button></>}>
        <Field label="Motivo" required><Textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder={ask === 'reverse' ? 'Ex.: escritório reenviou o resumo com horas extras corrigidas' : 'Ex.: total diverge do relatório do escritório'} /></Field>
      </Modal>
    </Drawer>
  );
}

/* ---------------- Configuração ---------------- */

function PayrollSettings() {
  const { db, api } = useStore();
  const user = useCurrentUser();
  const toast = useToast();
  const [cfg, setCfg] = useState<PayrollConfig>(db.payrollConfig);
  const [deps, setDeps] = useState(db.settings.departments);
  const editable = canApprovePayroll(user.role);
  const row = (label: string, value: string, onChange: (v: string) => void) => (
    <div className="grid items-center gap-2 sm:grid-cols-[230px_minmax(0,1fr)]"><span className="text-sm text-ink-soft">{label}</span><AccountSelect value={value} onChange={onChange} /></div>
  );
  return (
    <div className="grid gap-6 xl:grid-cols-2">
      <Card>
        <CardHeader title="Mapa de contas da folha" subtitle="Validado pela Contabilidade" icon={Settings2} />
        <div className="space-y-3">
          <p className="text-xs font-bold uppercase tracking-wide text-ink-muted">Débitos</p>
          {row('Salários — departamentos produtivos', cfg.debit.salaries.productive, (v) => setCfg({ ...cfg, debit: { ...cfg.debit, salaries: { ...cfg.debit.salaries, productive: v } } }))}
          {row('Salários — administrativo/comercial', cfg.debit.salaries.admin, (v) => setCfg({ ...cfg, debit: { ...cfg.debit, salaries: { ...cfg.debit.salaries, admin: v } } }))}
          {row('Encargos — produtivos', cfg.debit.charges.productive, (v) => setCfg({ ...cfg, debit: { ...cfg.debit, charges: { ...cfg.debit.charges, productive: v } } }))}
          {row('Encargos — demais', cfg.debit.charges.admin, (v) => setCfg({ ...cfg, debit: { ...cfg.debit, charges: { ...cfg.debit.charges, admin: v } } }))}
          {row('Benefícios', cfg.debit.benefits, (v) => setCfg({ ...cfg, debit: { ...cfg.debit, benefits: v } }))}
          {row('Provisões (férias e 13º)', cfg.debit.provisions, (v) => setCfg({ ...cfg, debit: { ...cfg.debit, provisions: v } }))}
          <p className="pt-2 text-xs font-bold uppercase tracking-wide text-ink-muted">Créditos</p>
          {row('Salários a pagar (líquido)', cfg.credit.net, (v) => setCfg({ ...cfg, credit: { ...cfg.credit, net: v } }))}
          {row('Tributos e retenções', cfg.credit.withholdings, (v) => setCfg({ ...cfg, credit: { ...cfg.credit, withholdings: v } }))}
          {row('Encargos a recolher', cfg.credit.charges, (v) => setCfg({ ...cfg, credit: { ...cfg.credit, charges: v } }))}
          {row('Benefícios a pagar', cfg.credit.benefits, (v) => setCfg({ ...cfg, credit: { ...cfg.credit, benefits: v } }))}
          {row('Provisões a pagar', cfg.credit.provisions, (v) => setCfg({ ...cfg, credit: { ...cfg.credit, provisions: v } }))}
        </div>
      </Card>
      <div className="space-y-6">
        <Card>
          <CardHeader title="Política de contabilização" />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Agrupar lançamentos por"><Select value={cfg.grouping} onChange={(e) => setCfg({ ...cfg, grouping: e.target.value as PayrollConfig['grouping'] })}><option value="competencia">Competência (total)</option><option value="centroCusto">Centro de custo</option><option value="colaborador">Colaborador</option></Select></Field>
            <Field label="Tolerância de conferência (R$)"><Input type="number" step="0.01" value={cfg.tolerance} onChange={(e) => setCfg({ ...cfg, tolerance: Number(e.target.value) })} /></Field>
            <div className="sm:col-span-2"><Toggle checked={cfg.generatePayables} onChange={(v) => setCfg({ ...cfg, generatePayables: v })} label="Gerar contas a pagar (salários, benefícios, FGTS, retenções) ao contabilizar" /></div>
          </div>
        </Card>
        <Card>
          <CardHeader title="Departamentos" subtitle="Departamentos produtivos lançam a folha em custos de produção" />
          <ul className="space-y-2">
            {deps.map((d, i) => (
              <li key={d.name} className="grid grid-cols-[minmax(0,1fr)_150px_auto] items-center gap-2 text-sm">
                <span className="font-semibold">{d.name}</span>
                <Select value={d.costCenter} onChange={(e) => setDeps(deps.map((x, j) => (j === i ? { ...x, costCenter: e.target.value } : x)))} aria-label="Centro de custo">{db.settings.costCenters.map((c) => <option key={c}>{c}</option>)}</Select>
                <Toggle checked={d.productive} onChange={(v) => setDeps(deps.map((x, j) => (j === i ? { ...x, productive: v } : x)))} label="Produtivo" />
              </li>
            ))}
          </ul>
        </Card>
        <Card>
          <CardHeader title="Layouts salvos" icon={FileSpreadsheet} />
          {cfg.layouts.length ? cfg.layouts.map((l) => (
            <div key={l.id} className="mb-2 flex items-start justify-between gap-2 rounded-xl border border-slate-100 p-3 text-sm">
              <div><p className="font-semibold">{l.name}</p><p className="text-xs text-ink-muted">{l.office} · {Object.keys(l.mapping).length} campos · criado por {l.createdBy}</p></div>
              {editable && <IconButton icon={Trash2} label="Remover layout" onClick={() => { api.deletePayrollLayout(l.id); setCfg({ ...cfg, layouts: cfg.layouts.filter((x) => x.id !== l.id) }); }} />}
            </div>
          )) : <p className="text-sm text-ink-soft">Nenhum layout salvo.</p>}
        </Card>
        {editable ? (
          <Button icon={Save} onClick={() => { const ok = attempt(() => { api.savePayrollConfig(cfg); api.updateSettings({ departments: deps }); }, (m) => toast.error('Erro', m)); if (ok) toast.success('Configuração da folha salva'); }}>Salvar configuração</Button>
        ) : <p className="flex items-center gap-2 text-xs text-ink-muted"><Lock className="h-3.5 w-3.5" /> Alterações pela Contabilidade ou Administrador</p>}
      </div>
    </div>
  );
}

/* ---------------- Página ---------------- */

export default function Payroll() {
  const { db } = useStore();
  const user = useCurrentUser();
  const [tab, setTab] = useState<'folhas' | 'config'>('folhas');
  const [wizard, setWizard] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
  const money_ = canSeeMoney(user.role);
  const list = [...db.payrollImports].sort((a, b) => b.competence.localeCompare(a.competence) || b.importedAt.localeCompare(a.importedAt));
  const pending = list.filter((x) => ['Aguardando aprovação', 'Importado'].includes(x.status)).length;
  const last = list.find((x) => x.status === 'Contabilizado');

  return (
    <div>
      <PageHeader
        title="Folha importada"
        subtitle="Resumo da folha enviado pelo escritório contábil: validação, aprovação e contabilização automática."
        crumbs={[{ label: 'Recursos humanos' }, { label: 'Folha' }]}
        actions={canImportPayroll(user.role) && <Button icon={Upload} onClick={() => setWizard(true)}>Importar resumo</Button>}
      />
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <Card><p className="text-xs text-ink-muted">Última folha contabilizada</p><p className="text-xl font-extrabold">{last ? monthLabel(last.competence) : '—'}</p>{last && money_ && <p className="text-xs text-ink-soft">{money(last.totals.expected)} · lote {last.batchId}</p>}</Card>
        <Card><p className="text-xs text-ink-muted">Aguardando aprovação / contabilização</p><p className="text-xl font-extrabold text-amber-600">{pending}</p></Card>
        <Card><p className="text-xs text-ink-muted">Arquivos com inconsistências</p><p className="text-xl font-extrabold text-rose-600">{list.filter((x) => x.status === 'Com inconsistências').length}</p></Card>
      </div>
      <div className="mb-4"><Tabs value={tab} onChange={setTab} tabs={[{ id: 'folhas', label: 'Competências', count: list.length }, { id: 'config', label: 'Mapa de contas e layouts' }]} /></div>
      {tab === 'folhas' ? (
        <Card>
          <Table head={<><th>Competência</th><th>Arquivo</th><th>Escritório</th><th>Importado</th><th className="text-right">Bruto</th><th className="text-right">Descontos</th><th className="text-right">Encargos</th><th className="text-right">Líquido</th><th>Colab.</th><th>Validação</th><th>Contabilização</th><th>Lote</th><th>Responsável</th></>} empty={!list.length && <EmptyState icon={FileSpreadsheet} title="Nenhuma folha importada" />}>
            {list.map((i) => (
              <tr key={i.id} className="cursor-pointer" onClick={() => setSel(i.id)}>
                <td className="font-bold">{monthLabel(i.competence)}</td>
                <td className="max-w-[180px] truncate text-ink-soft" title={i.fileName}>{i.fileName}</td>
                <td className="max-w-[140px] truncate text-ink-soft">{i.office}</td>
                <td className="whitespace-nowrap text-ink-soft">{fmtDateTime(i.importedAt)}</td>
                {(['gross', 'deductions', 'charges', 'net'] as const).map((k) => <td key={k} className="text-right tabular-nums">{money_ ? money(i.totals[k]) : '•••'}</td>)}
                <td>{i.totals.employees}</td>
                <td>{['Com inconsistências'].includes(i.status) ? <span className="text-xs font-semibold text-rose-600">{i.errors.length} erro(s)</span> : <span className="text-xs font-semibold text-emerald-600">OK{i.diff ? ` (dif. ${money(i.diff)})` : ''}</span>}</td>
                <td><Status s={i.status} /></td>
                <td className="font-mono text-xs">{i.batchId ?? '—'}</td>
                <td className="whitespace-nowrap text-xs text-ink-soft">{i.postedBy ?? i.approvedBy ?? i.importedBy}</td>
              </tr>
            ))}
          </Table>
          <p className="mt-3 text-[11px] text-ink-muted">Estados: Arquivo recebido → Em validação → Com inconsistências ou Aguardando aprovação → Importado → Contabilizado → (Estornado). Nada é contabilizado sem aprovação.</p>
        </Card>
      ) : (
        <PayrollSettings />
      )}
      <ImportWizard open={wizard} onClose={() => setWizard(false)} onDone={(id) => setSel(id)} />
      {sel && <PayrollDetail imp={db.payrollImports.find((x) => x.id === sel)} onClose={() => setSel(null)} />}
    </div>
  );
}
