import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, Lock, Pencil, Plus, Save, Search, Settings2 } from 'lucide-react';
import type { Account, AccountingMap, AssetCategory, ExpenseCategory, PaymentMethod } from '../../../types';
import { attempt, canCloseBooks, useCurrentUser, useStore } from '../../../store/StoreContext';
import { Button, Card, Field, IconButton, Input, Modal, PageHeader, Select, Tabs, Toggle } from '../../../components/ui';
import { AccountSelect } from '../../../components/admin/AccountingUi';
import { useToast } from '../../../components/Toast';
import { balanceOf, GROUP_LABEL } from '../../../lib/accounting';
import { cls, money, paymentLabel } from '../../../lib/format';

export default function ChartOfAccounts() {
  const { db, api } = useStore();
  const user = useCurrentUser();
  const toast = useToast();
  const editable = canCloseBooks(user.role);
  const [tab, setTab] = useState<'plano' | 'param'>('plano');
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState<{ acc: Account; isNew: boolean } | null>(null);
  const [map, setMap] = useState<AccountingMap>(db.accountingMap);

  const rows = useMemo(() => {
    const t = q.toLowerCase();
    return db.accounts.filter((a) => !t || `${a.code} ${a.name}`.toLowerCase().includes(t));
  }, [db.accounts, q]);

  const newChild = (parent: Account) => {
    const siblings = db.accounts.filter((a) => a.parent === parent.code);
    const last = siblings.map((s) => Number(s.code.split('.').pop())).reduce((m, n) => Math.max(m, n), 0);
    const code = `${parent.code}.${String(last + 1).padStart(parent.code.split('.').length >= 2 ? 2 : 1, '0')}`;
    setEdit({ isNew: true, acc: { code, name: '', group: parent.group, nature: parent.nature, synthetic: false, parent: parent.code, active: true, allowManual: true, current: parent.current } });
  };

  const save = () => {
    if (!edit) return;
    if (edit.acc.name.trim().length < 3) return toast.error('Informe o nome da conta');
    if (attempt(() => api.saveAccount({ ...edit.acc, name: edit.acc.name.trim() }, edit.isNew), (m) => toast.error('Não foi possível salvar', m))) {
      toast.success(edit.isNew ? 'Conta criada' : 'Conta atualizada', `${edit.acc.code} ${edit.acc.name}`);
      setEdit(null);
    }
  };

  const mapRow = (label: string, value: string, onChange: (v: string) => void) => (
    <div key={label} className="grid items-center gap-2 sm:grid-cols-[220px_minmax(0,1fr)]">
      <span className="text-sm text-ink-soft">{label}</span>
      <AccountSelect value={value} onChange={onChange} />
    </div>
  );

  return (
    <div>
      <PageHeader
        title="Plano de contas"
        subtitle="Estrutura hierárquica e contas usadas nos lançamentos automáticos."
        crumbs={[{ label: 'Contabilidade' }, { label: 'Plano de contas' }]}
        actions={!editable && <span className="flex items-center gap-1.5 rounded-xl bg-slate-100 px-3 py-2 text-xs font-semibold text-ink-soft"><Lock className="h-3.5 w-3.5" /> Somente leitura para este perfil</span>}
      />
      <div className="mb-4">
        <Tabs value={tab} onChange={setTab} tabs={[{ id: 'plano', label: 'Plano de contas', count: db.accounts.length }, { id: 'param', label: 'Parametrização dos lançamentos' }]} />
      </div>

      {tab === 'plano' ? (
        <Card>
          <label className="relative mb-4 block max-w-sm">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por código ou nome" className="pl-9" />
          </label>
          <div className="-mx-5 overflow-x-auto">
            <table className="w-full min-w-[820px] text-sm">
              <thead>
                <tr className="border-b border-slate-100 text-left text-[11px] uppercase tracking-wide text-ink-muted [&>th]:px-5 [&>th]:py-2.5">
                  <th>Conta</th>
                  <th>Tipo</th>
                  <th>Grupo</th>
                  <th>Natureza</th>
                  <th>Lanç. manual</th>
                  <th>Status</th>
                  <th className="text-right">Saldo atual</th>
                  <th />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-50">
                {rows.map((a) => {
                  const depth = a.code.split('.').length - 1;
                  const bal = balanceOf(db, a.code);
                  return (
                    <tr key={a.code} className={cls('hover:bg-slate-50/70 [&>td]:px-5 [&>td]:py-2', a.synthetic && 'bg-slate-50/50', !a.active && 'opacity-50')}>
                      <td>
                        <span style={{ paddingLeft: depth * 16 }} className={cls('inline-flex items-center gap-2', a.synthetic ? 'font-bold' : '')}>
                          <span className="font-mono text-xs text-ink-muted">{a.code}</span> {a.name}
                        </span>
                      </td>
                      <td><span className={cls('rounded-md px-2 py-0.5 text-[11px] font-semibold', a.synthetic ? 'bg-grape-50 text-grape-700' : 'bg-royal-50 text-royal-700')}>{a.synthetic ? 'Sintética' : 'Analítica'}</span></td>
                      <td className="text-ink-soft">{GROUP_LABEL[a.group]}</td>
                      <td className="text-ink-soft">{a.nature === 'D' ? 'Devedora' : 'Credora'}</td>
                      <td>{a.synthetic ? <span className="text-ink-muted">—</span> : <Toggle checked={a.allowManual} onChange={(v) => editable ? attempt(() => api.saveAccount({ ...a, allowManual: v }, false), toast.error.bind(null, 'Erro')) : toast.error('Sem permissão')} />}</td>
                      <td><Toggle checked={a.active} onChange={(v) => editable ? attempt(() => api.saveAccount({ ...a, active: v }, false), toast.error.bind(null, 'Erro')) : toast.error('Sem permissão')} /></td>
                      <td className={cls('text-right tabular-nums', a.synthetic && 'font-bold', bal < 0 && 'text-rose-600')}>
                        {a.synthetic ? money(bal) : <Link to={`/admin/razao?conta=${a.code}`} className="hover:text-royal-600 hover:underline">{money(bal)}</Link>}
                      </td>
                      <td className="text-right">
                        {editable && (a.synthetic ? <IconButton icon={Plus} label="Nova subconta" onClick={() => newChild(a)} /> : <IconButton icon={Pencil} label="Editar" onClick={() => setEdit({ acc: { ...a }, isNew: false })} />)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-4 flex items-start gap-2 rounded-xl bg-sun-50 p-3 text-xs text-amber-800">
            <BookOpen className="mt-0.5 h-4 w-4 shrink-0" /> Plano de contas sugerido para a demo. Ele deve ser parametrizado e validado pelo contador responsável antes de qualquer escrituração oficial. Contas com movimento não são excluídas — apenas inativadas.
          </p>
        </Card>
      ) : (
        <Card>
          <p className="mb-5 flex items-center gap-2 text-sm text-ink-soft"><Settings2 className="h-4 w-4" /> Contas usadas quando o sistema gera lançamentos a partir de pedidos, recebimentos, despesas e patrimônio.</p>
          <div className="grid gap-8 xl:grid-cols-2">
            <div className="space-y-3">
              <p className="text-xs font-bold uppercase tracking-wide text-ink-muted">Vendas e recebimentos</p>
              {mapRow('Clientes (a receber)', map.customers, (v) => setMap({ ...map, customers: v }))}
              {mapRow('Receita de vendas', map.sales, (v) => setMap({ ...map, sales: v }))}
              {mapRow('Receita de fretes', map.freightRevenue, (v) => setMap({ ...map, freightRevenue: v }))}
              {mapRow('Descontos concedidos', map.discounts, (v) => setMap({ ...map, discounts: v }))}
              {mapRow('Devoluções / reembolsos', map.refunds, (v) => setMap({ ...map, refunds: v }))}
              {mapRow('Taxas de pagamento', map.fees, (v) => setMap({ ...map, fees: v }))}
              <p className="pt-3 text-xs font-bold uppercase tracking-wide text-ink-muted">Conta de caixa por forma de pagamento</p>
              {(Object.keys(map.cash) as PaymentMethod[]).map((k) => mapRow(paymentLabel[k], map.cash[k], (v) => setMap({ ...map, cash: { ...map.cash, [k]: v } })))}
            </div>
            <div className="space-y-3">
              <p className="text-xs font-bold uppercase tracking-wide text-ink-muted">Despesas por categoria financeira</p>
              {(Object.keys(map.expense) as ExpenseCategory[]).map((k) => mapRow(k, map.expense[k], (v) => setMap({ ...map, expense: { ...map.expense, [k]: v } })))}
              {mapRow('Fornecedores', map.suppliers, (v) => setMap({ ...map, suppliers: v }))}
              <p className="pt-3 text-xs font-bold uppercase tracking-wide text-ink-muted">Patrimônio</p>
              {(Object.keys(map.assets) as AssetCategory[]).map((k) => mapRow(k, map.assets[k], (v) => setMap({ ...map, assets: { ...map.assets, [k]: v } })))}
              {mapRow('Despesa de depreciação', map.depreciationExpense, (v) => setMap({ ...map, depreciationExpense: v }))}
              {mapRow('Depreciação acumulada', map.accumulatedDepreciation, (v) => setMap({ ...map, accumulatedDepreciation: v }))}
              {mapRow('Perda na baixa de ativos', map.disposalLoss, (v) => setMap({ ...map, disposalLoss: v }))}
              {mapRow('Destino do resultado anual', map.retainedEarnings, (v) => setMap({ ...map, retainedEarnings: v }))}
            </div>
          </div>
          {editable && (
            <Button className="mt-6" icon={Save} onClick={() => attempt(() => api.saveAccountingMap(map), (m) => toast.error('Erro', m)) && toast.success('Parametrização salva', 'Vale para os próximos lançamentos automáticos.')}>
              Salvar parametrização
            </Button>
          )}
        </Card>
      )}

      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.isNew ? 'Nova conta analítica' : 'Editar conta'} footer={<><Button variant="outline" onClick={() => setEdit(null)}>Cancelar</Button><Button onClick={save}>Salvar</Button></>}>
        {edit && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Código"><Input value={edit.acc.code} disabled={!edit.isNew} onChange={(e) => setEdit({ ...edit, acc: { ...edit.acc, code: e.target.value } })} /></Field>
            <Field label="Conta pai"><Input value={edit.acc.parent ?? ''} disabled /></Field>
            <Field label="Nome" required className="sm:col-span-2"><Input value={edit.acc.name} onChange={(e) => setEdit({ ...edit, acc: { ...edit.acc, name: e.target.value } })} autoFocus /></Field>
            <Field label="Natureza"><Select value={edit.acc.nature} disabled={!edit.isNew} onChange={(e) => setEdit({ ...edit, acc: { ...edit.acc, nature: e.target.value as 'D' | 'C' } })}><option value="D">Devedora</option><option value="C">Credora</option></Select></Field>
            <Field label="Centro de custo padrão"><Select value={edit.acc.costCenter ?? ''} onChange={(e) => setEdit({ ...edit, acc: { ...edit.acc, costCenter: e.target.value || undefined } })}><option value="">Nenhum</option>{db.settings.costCenters.map((c) => <option key={c}>{c}</option>)}</Select></Field>
            <div className="flex flex-wrap gap-6 sm:col-span-2">
              <Toggle checked={edit.acc.active} onChange={(v) => setEdit({ ...edit, acc: { ...edit.acc, active: v } })} label="Ativa" />
              <Toggle checked={edit.acc.allowManual} onChange={(v) => setEdit({ ...edit, acc: { ...edit.acc, allowManual: v } })} label="Permite lançamento manual" />
            </div>
            <p className="text-xs text-ink-muted sm:col-span-2">Grupo: {GROUP_LABEL[edit.acc.group]}. As alterações ficam registradas no log de auditoria.</p>
          </div>
        )}
      </Modal>
    </div>
  );
}
