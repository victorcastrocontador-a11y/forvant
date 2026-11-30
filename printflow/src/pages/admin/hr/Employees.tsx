import { useMemo, useState } from 'react';
import { Eye, EyeOff, Lock, Pencil, Plus, Search, UserRound, Users } from 'lucide-react';
import type { Employee, EmployeeStatus, EmploymentBond } from '../../../types';
import { attempt, canSeePersonal, useCurrentUser, useStore } from '../../../store/StoreContext';
import { Avatar, Button, Card, EmptyState, Field, IconButton, Input, Modal, PageHeader, Select, Table, Tabs, Textarea } from '../../../components/ui';
import { useToast } from '../../../components/Toast';
import { cls, fmtDate, isoDate, today } from '../../../lib/format';

const STATUS: EmployeeStatus[] = ['Ativo', 'Afastado', 'Desligado'];
const BONDS: EmploymentBond[] = ['CLT', 'Pró-labore', 'Estágio', 'Temporário', 'Autônomo'];
const statusStyle: Record<EmployeeStatus, string> = { Ativo: 'bg-emerald-50 text-emerald-700', Afastado: 'bg-amber-50 text-amber-700', Desligado: 'bg-slate-100 text-slate-500' };

export const maskCpf = (cpf: string) => cpf.replace(/^(\d{3})\.(\d{3})\.(\d{3})-(\d{2})$/, '***.$2.***-**');

export default function Employees() {
  const { db, api } = useStore();
  const user = useCurrentUser();
  const toast = useToast();
  const personal = canSeePersonal(user.role);
  const [tab, setTab] = useState<'todos' | EmployeeStatus>('Ativo');
  const [q, setQ] = useState('');
  const [dept, setDept] = useState('');
  const [edit, setEdit] = useState<{ e: Employee; isNew: boolean } | null>(null);
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});

  const list = useMemo(() => db.employees.filter((e) => (tab === 'todos' || e.status === tab) && (!dept || e.department === dept) && (!q || `${e.code} ${e.name} ${e.role}`.toLowerCase().includes(q.toLowerCase()))), [db.employees, tab, dept, q]);
  const count = (s: EmployeeStatus) => db.employees.filter((e) => e.status === s).length;

  const reveal = (e: Employee) => {
    if (revealed[e.id]) return setRevealed({ ...revealed, [e.id]: false });
    if (attempt(() => api.logPersonalView(e.id, 'CPF e dados bancários'), (m) => toast.error('Sem permissão', m))) {
      setRevealed({ ...revealed, [e.id]: true });
      toast.info('Visualização registrada na auditoria');
    }
  };

  const blank = (): Employee => {
    const n = db.employees.reduce((m, x) => Math.max(m, Number(x.code.split('-')[1]) || 0), 0) + 1;
    const d0 = db.settings.departments[0];
    return { id: '', code: `COL-${String(n).padStart(3, '0')}`, name: '', cpf: '', role: '', department: d0.name, costCenter: d0.costCenter, location: 'Loja Centro', admittedAt: isoDate(today()), bond: 'CLT', status: 'Ativo', notes: '' };
  };

  const save = () => {
    if (!edit) return;
    const e = edit.e;
    if (e.name.trim().length < 3 || !e.role.trim()) return toast.error('Informe nome e cargo');
    if (!/^\d{3}\.\d{3}\.\d{3}-\d{2}$/.test(e.cpf)) return toast.error('CPF no formato 000.000.000-00');
    if (e.status === 'Desligado' && !e.terminatedAt) return toast.error('Informe a data de desligamento');
    if (attempt(() => api.saveEmployee({ ...e, name: e.name.trim() }), (m) => toast.error('Não foi possível salvar', m))) {
      toast.success(edit.isNew ? 'Colaborador cadastrado' : 'Colaborador atualizado', 'Alteração registrada na auditoria.');
      setEdit(null);
    }
  };
  const set = <K extends keyof Employee>(k: K, v: Employee[K]) => edit && setEdit({ ...edit, e: { ...edit.e, [k]: v } });

  return (
    <div>
      <PageHeader
        title="Colaboradores"
        subtitle="Cadastro operacional de RH. A folha é calculada pelo escritório contábil."
        crumbs={[{ label: 'Recursos humanos' }, { label: 'Colaboradores' }]}
        actions={personal ? <Button icon={Plus} onClick={() => setEdit({ e: blank(), isNew: true })}>Novo colaborador</Button> : <span className="flex items-center gap-1.5 rounded-xl bg-slate-100 px-3 py-2 text-xs font-semibold text-ink-soft"><Lock className="h-3.5 w-3.5" /> Dados pessoais ocultos para este perfil</span>}
      />
      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center">
        <Tabs value={tab} onChange={setTab} tabs={[...STATUS.map((s) => ({ id: s, label: s, count: count(s) })), { id: 'todos' as const, label: 'Todos', count: db.employees.length }]} />
        <div className="flex gap-2 lg:ml-auto">
          <Select value={dept} onChange={(e) => setDept(e.target.value)} className="w-44" aria-label="Departamento"><option value="">Todos os departamentos</option>{db.settings.departments.map((d) => <option key={d.name}>{d.name}</option>)}</Select>
          <label className="relative w-56"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" /><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nome, matrícula ou cargo" className="pl-9" /></label>
        </div>
      </div>
      <Card>
        <Table head={<><th>Colaborador</th><th>Cargo</th><th>Departamento</th><th>Centro de custo</th><th>Vínculo</th><th>Admissão</th><th>Situação</th><th>CPF</th><th /></>} empty={!list.length && <EmptyState icon={Users} title="Nenhum colaborador no filtro" />}>
          {list.map((e) => (
            <tr key={e.id}>
              <td><div className="flex items-center gap-3"><Avatar name={e.name} /><div><p className="font-semibold">{e.name}</p><p className="text-xs text-ink-muted">{e.code} · {e.location}</p></div></div></td>
              <td className="text-ink-soft">{e.role}</td>
              <td>{e.department}</td>
              <td className="text-ink-soft">{e.costCenter}</td>
              <td className="text-ink-soft">{e.bond}</td>
              <td className="whitespace-nowrap text-ink-soft">{fmtDate(e.admittedAt)}{e.terminatedAt && <span className="block text-xs">saída {fmtDate(e.terminatedAt)}</span>}</td>
              <td><span className={cls('rounded-md px-2 py-0.5 text-[11px] font-semibold', statusStyle[e.status])}>{e.status}</span></td>
              <td className="whitespace-nowrap font-mono text-xs">
                {personal ? (revealed[e.id] ? <span>{e.cpf}{e.bank && <span className="block text-ink-muted">Bco {e.bank.bank} ag {e.bank.agency} cc {e.bank.account}</span>}</span> : maskCpf(e.cpf)) : '•••'}
              </td>
              <td>
                <div className="flex justify-end gap-1">
                  {personal && <IconButton icon={revealed[e.id] ? EyeOff : Eye} label={revealed[e.id] ? 'Ocultar dados pessoais' : 'Ver dados pessoais (registra acesso)'} onClick={() => reveal(e)} />}
                  {personal && <IconButton icon={Pencil} label="Editar" onClick={() => setEdit({ e: { ...e }, isNew: false })} />}
                </div>
              </td>
            </tr>
          ))}
        </Table>
        <p className="mt-3 text-[11px] text-ink-muted">CPF e dados bancários aparecem mascarados. Cada visualização e alteração fica no log de auditoria. Produção e atendimento não acessam este módulo.</p>
      </Card>

      <Modal open={!!edit} onClose={() => setEdit(null)} size="lg" title={edit?.isNew ? 'Novo colaborador' : `Editar ${edit?.e.code}`} footer={<><Button variant="outline" onClick={() => setEdit(null)}>Cancelar</Button><Button onClick={save}>Salvar</Button></>}>
        {edit && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Nome completo" required className="sm:col-span-2"><Input value={edit.e.name} onChange={(ev) => set('name', ev.target.value)} /></Field>
            <Field label="Matrícula (identificador interno)"><Input value={edit.e.code} onChange={(ev) => set('code', ev.target.value.toUpperCase())} /></Field>
            <Field label="CPF" required hint="Armazenamento protegido (simulado)"><Input value={edit.e.cpf} onChange={(ev) => { const d = ev.target.value.replace(/\D/g, '').slice(0, 11); set('cpf', d.replace(/^(\d{3})(\d{3})(\d{3})(\d{0,2}).*/, '$1.$2.$3-$4').replace(/[.-]$/, '')); }} placeholder="000.000.000-00" /></Field>
            <Field label="Cargo" required><Input value={edit.e.role} onChange={(ev) => set('role', ev.target.value)} /></Field>
            <Field label="Departamento"><Select value={edit.e.department} onChange={(ev) => { const d = db.settings.departments.find((x) => x.name === ev.target.value)!; setEdit({ ...edit, e: { ...edit.e, department: d.name, costCenter: d.costCenter } }); }}>{db.settings.departments.map((d) => <option key={d.name}>{d.name}</option>)}</Select></Field>
            <Field label="Centro de custo"><Select value={edit.e.costCenter} onChange={(ev) => set('costCenter', ev.target.value)}>{db.settings.costCenters.map((c) => <option key={c}>{c}</option>)}</Select></Field>
            <Field label="Unidade / local de trabalho"><Input value={edit.e.location} onChange={(ev) => set('location', ev.target.value)} /></Field>
            <Field label="Tipo de vínculo"><Select value={edit.e.bond} onChange={(ev) => set('bond', ev.target.value as EmploymentBond)}>{BONDS.map((b) => <option key={b}>{b}</option>)}</Select></Field>
            <Field label="Situação"><Select value={edit.e.status} onChange={(ev) => set('status', ev.target.value as EmployeeStatus)}>{STATUS.map((b) => <option key={b}>{b}</option>)}</Select></Field>
            <Field label="Admissão"><Input type="date" value={edit.e.admittedAt} onChange={(ev) => set('admittedAt', ev.target.value)} /></Field>
            <Field label="Desligamento"><Input type="date" value={edit.e.terminatedAt ?? ''} onChange={(ev) => set('terminatedAt', ev.target.value || undefined)} /></Field>
            <Field label="Dados bancários" className="sm:col-span-2" hint="Somente quando necessários ao fluxo autorizado (pagamento de salários).">
              <div className="grid grid-cols-3 gap-2">
                <Input placeholder="Banco" value={edit.e.bank?.bank ?? ''} onChange={(ev) => set('bank', { agency: '', account: '', ...edit.e.bank, bank: ev.target.value })} />
                <Input placeholder="Agência" value={edit.e.bank?.agency ?? ''} onChange={(ev) => set('bank', { bank: '', account: '', ...edit.e.bank, agency: ev.target.value })} />
                <Input placeholder="Conta" value={edit.e.bank?.account ?? ''} onChange={(ev) => set('bank', { bank: '', agency: '', ...edit.e.bank, account: ev.target.value })} />
              </div>
            </Field>
            <Field label="Observações internas" className="sm:col-span-2"><Textarea className="min-h-[60px]" value={edit.e.notes} onChange={(ev) => set('notes', ev.target.value)} /></Field>
            <p className="flex items-center gap-2 text-xs text-ink-muted sm:col-span-2"><UserRound className="h-3.5 w-3.5" /> Salário não é cadastrado aqui: os valores vêm do resumo da folha do escritório.</p>
          </div>
        )}
      </Modal>
    </div>
  );
}
