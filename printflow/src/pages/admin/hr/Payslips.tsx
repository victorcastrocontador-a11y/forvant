import { useMemo, useState } from 'react';
import { Eye, FileText, History, Lock, Replace, Upload } from 'lucide-react';
import type { Payslip } from '../../../types';
import { attempt, canSeePayslips, useCurrentUser, useStore } from '../../../store/StoreContext';
import { Button, Card, EmptyState, Field, Input, Modal, PageHeader, Select, Textarea } from '../../../components/ui';
import { monthLabel } from '../../../components/admin/AccountingUi';
import { useToast } from '../../../components/Toast';
import { cls, fmtDateTime } from '../../../lib/format';

export default function Payslips() {
  const { db, api } = useStore();
  const user = useCurrentUser();
  const toast = useToast();
  const allowed = canSeePayslips(user.role);
  const comps = [...new Set([...db.payrollImports.map((i) => i.competence), ...db.payslips.map((p) => p.competence)])].sort().reverse();
  const [comp, setComp] = useState(comps[0] ?? '');
  const [staged, setStaged] = useState<{ file: string; size: number; employeeId: string }[]>([]);
  const [replace, setReplace] = useState<{ p: Payslip; file?: string; size: number; reason: string } | null>(null);
  const [view, setView] = useState<Payslip | null>(null);
  const [origin, setOrigin] = useState(db.payrollConfig.offices[0] ?? '');
  const emps = useMemo(() => db.employees.filter((e) => e.status !== 'Desligado' || db.payslips.some((p) => p.employeeId === e.id && p.competence === comp)), [db, comp]);

  if (!allowed) return <Card><EmptyState icon={Lock} title="Holerites restritos" description="Somente RH e Administrador acessam holerites (seção 24.5)." /></Card>;

  const onFiles = (files: FileList | null) => {
    if (!files) return;
    const list = Array.from(files).map((f) => {
      if (!/\.pdf$/i.test(f.name)) toast.error('Arquivo ignorado', `${f.name} não é PDF`);
      const code = f.name.toUpperCase().match(/COL-?(\d{3})/)?.[1];
      const emp = code ? db.employees.find((e) => e.code === `COL-${code}`) : undefined;
      return { file: f.name, size: Math.max(1, Math.round(f.size / 1024)), employeeId: emp?.id ?? '' };
    }).filter((x) => /\.pdf$/i.test(x.file));
    setStaged(list);
  };

  const confirm = () => {
    if (staged.some((s) => !s.employeeId)) return toast.error('Associe todos os arquivos a um colaborador');
    const dup = staged.filter((s) => db.payslips.some((p) => p.employeeId === s.employeeId && p.competence === comp));
    if (dup.length) return toast.error('Já existe holerite para algum colaborador', 'Use "Substituir" para manter o histórico.');
    const ok = attempt(() => staged.forEach((s) => api.uploadPayslip(s.employeeId, comp, s.file, s.size, origin)), (m) => toast.error('Erro', m));
    if (ok) { toast.success(`${staged.length} holerite(s) armazenado(s)`, monthLabel(comp)); setStaged([]); }
  };

  return (
    <div>
      <PageHeader title="Holerites" subtitle="Documentos recebidos do escritório contábil, com acesso restrito e histórico por competência." crumbs={[{ label: 'Recursos humanos' }, { label: 'Holerites' }]} />
      <Card className="mb-6">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Competência"><Input type="month" value={comp} onChange={(e) => setComp(e.target.value)} className="w-48" /></Field>
          <Field label="Origem" className="min-w-[240px] flex-1"><Input value={origin} onChange={(e) => setOrigin(e.target.value)} /></Field>
          <label className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl bg-royal-600 px-4 text-sm font-semibold text-white hover:bg-royal-700">
            <Upload className="h-4 w-4" /> Enviar PDFs
            <input type="file" accept=".pdf" multiple className="sr-only" onChange={(e) => { onFiles(e.target.files); e.target.value = ''; }} />
          </label>
        </div>
        <p className="mt-2 text-xs text-ink-muted">Arquivos com a matrícula no nome (ex.: <code>holerite-COL-004.pdf</code>) são associados automaticamente. Lote compactado (.zip) seria descompactado no servidor.</p>
        {staged.length > 0 && (
          <div className="mt-4 space-y-2 rounded-2xl bg-slate-50 p-4">
            {staged.map((s, i) => (
              <div key={i} className="grid items-center gap-2 sm:grid-cols-[minmax(0,1fr)_260px]">
                <span className="flex items-center gap-2 truncate text-sm"><FileText className="h-4 w-4 text-royal-600" /> {s.file} <span className="text-xs text-ink-muted">{s.size} KB</span></span>
                <Select value={s.employeeId} onChange={(e) => setStaged(staged.map((x, j) => (j === i ? { ...x, employeeId: e.target.value } : x)))} aria-label="Colaborador" className={!s.employeeId ? 'border-rose-300' : ''}>
                  <option value="">Associar ao colaborador…</option>
                  {db.employees.map((e) => <option key={e.id} value={e.id}>{e.code} {e.name}</option>)}
                </Select>
              </div>
            ))}
            <div className="flex gap-2 pt-2"><Button size="sm" onClick={confirm}>Armazenar {staged.length} holerite(s)</Button><Button size="sm" variant="ghost" onClick={() => setStaged([])}>Cancelar</Button></div>
          </div>
        )}
      </Card>

      <Card>
        <div className="-mx-5 overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead><tr className="border-b border-slate-100 text-left text-[11px] uppercase tracking-wide text-ink-muted [&>th]:px-5 [&>th]:py-2"><th>Colaborador</th>{comps.slice(0, 4).map((c) => <th key={c} >{monthLabel(c)}</th>)}</tr></thead>
            <tbody className="divide-y divide-slate-50">
              {emps.map((e) => (
                <tr key={e.id} className="[&>td]:px-5 [&>td]:py-2">
                  <td><p className="font-semibold">{e.name}</p><p className="text-xs text-ink-muted">{e.code} · {e.department}</p></td>
                  {comps.slice(0, 4).map((c) => {
                    const p = db.payslips.find((x) => x.employeeId === e.id && x.competence === c);
                    return (
                      <td key={c}>
                        {p ? (
                          <div className="flex items-center gap-1">
                            <button onClick={() => { if (attempt(() => api.viewPayslip(p.id), (m) => toast.error('Erro', m))) setView(p); }} className="flex items-center gap-1 rounded-lg bg-emerald-50 px-2 py-1 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"><Eye className="h-3.5 w-3.5" /> Ver</button>
                            <button onClick={() => setReplace({ p, size: 0, reason: '' })} className="rounded-lg p-1 text-ink-muted hover:bg-slate-100" aria-label="Substituir"><Replace className="h-3.5 w-3.5" /></button>
                            {p.previous.length > 0 && <span title={`${p.previous.length} versão(ões) anterior(es)`} className="flex items-center text-[10px] text-ink-muted"><History className="h-3 w-3" />{p.previous.length}</span>}
                          </div>
                        ) : <span className={cls('text-xs', c === comp ? 'text-amber-600' : 'text-ink-muted')}>pendente</span>}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-[11px] text-ink-muted">Cada visualização é registrada na auditoria. TODO(armazenamento de arquivos): bucket privado, separado dos arquivos públicos do site.</p>
      </Card>

      <Modal open={!!view} onClose={() => setView(null)} title={view ? `Holerite ${monthLabel(view.competence)}` : ''} subtitle={view ? db.employees.find((e) => e.id === view.employeeId)?.name : ''}>
        {view && (
          <div className="space-y-3 text-sm">
            <div className="flex h-48 items-center justify-center rounded-2xl border-2 border-dashed border-slate-200 bg-slate-50 text-ink-muted"><FileText className="mr-2 h-6 w-6" /> {view.fileName} (visualização simulada)</div>
            <p className="text-xs text-ink-soft">Recebido em {fmtDateTime(view.uploadedAt)} por {view.uploadedBy} · origem {view.origin} · {view.sizeKb} KB</p>
            {view.previous.length > 0 && <div><p className="text-xs font-bold uppercase text-ink-muted">Versões anteriores (preservadas)</p><ul className="mt-1 text-xs text-ink-soft">{view.previous.map((p, i) => <li key={i}>{p.fileName} — {fmtDateTime(p.uploadedAt)} por {p.uploadedBy} — substituído: {p.reason}</li>)}</ul></div>}
          </div>
        )}
      </Modal>
      <Modal open={!!replace} onClose={() => setReplace(null)} size="sm" title="Substituir holerite" subtitle="O documento anterior é mantido no histórico." footer={<><Button variant="outline" onClick={() => setReplace(null)}>Voltar</Button><Button onClick={() => { if (!replace?.file) return toast.error('Selecione o novo PDF'); if (attempt(() => api.uploadPayslip(replace.p.employeeId, replace.p.competence, replace.file!, replace.size, origin, replace.reason), (m) => toast.error('Erro', m))) { toast.success('Holerite substituído'); setReplace(null); } }}>Substituir</Button></>}>
        {replace && (
          <div className="space-y-3">
            <label className="flex cursor-pointer items-center gap-2 rounded-xl border-2 border-dashed border-slate-200 p-3 text-sm hover:border-royal-300"><Upload className="h-4 w-4 text-royal-600" /> {replace.file ?? 'Selecionar PDF'}<input type="file" accept=".pdf" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) setReplace({ ...replace, file: f.name, size: Math.round(f.size / 1024) }); }} /></label>
            <Field label="Motivo" required><Textarea value={replace.reason} onChange={(e) => setReplace({ ...replace, reason: e.target.value })} placeholder="Ex.: escritório corrigiu o desconto de VT" /></Field>
          </div>
        )}
      </Modal>
    </div>
  );
}
