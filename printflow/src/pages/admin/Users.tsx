import { useState } from 'react';
import { Check, Plus, ShieldCheck, X } from 'lucide-react';
import type { Role, User } from '../../types';
import { canAccess, ROLE_LABEL, useCurrentUser, useStore } from '../../store/StoreContext';
import { useAdminMenu } from '../../layouts/AdminLayout';
import { Avatar, Button, Card, CardHeader, Field, Input, Modal, PageHeader, Select, Table, Toggle } from '../../components/ui';
import { useToast } from '../../components/Toast';
import { cls, relativeTime, uid } from '../../lib/format';

/**
 * Usuários e permissões simulados.
 * TODO(autenticação real): convites por e-mail, senha com hash, 2FA e checagem de permissão (RBAC) em cada endpoint.
 */
const roles: Role[] = ['admin', 'atendimento', 'producao', 'financeiro', 'contador', 'rh', 'orcamentista'];
const colors = ['from-royal-600 to-grape-600', 'from-magenta-500 to-grape-600', 'from-tangerine-500 to-sun-400', 'from-emerald-500 to-royal-600'];

export default function Users() {
  const { db, api } = useStore();
  const me = useCurrentUser();
  const toast = useToast();
  const sections = useAdminMenu();
  const items = sections.flatMap((s) => s.items);
  const [edit, setEdit] = useState<User | null>(null);
  const [err, setErr] = useState('');

  const save = () => {
    if (!edit) return;
    if (edit.name.trim().length < 3 || !/^\S+@\S+\.\S+$/.test(edit.email)) return setErr('Informe nome e e-mail válidos.');
    api.saveUser({ ...edit, id: edit.id || uid('u') });
    toast.success(edit.id ? 'Usuário atualizado' : 'Usuário criado', 'Convite por e-mail simulado.');
    setEdit(null);
  };

  return (
    <div>
      <PageHeader title="Usuários e permissões" subtitle="Troque o usuário ativo no topo da tela para ver os menus de cada perfil." crumbs={[{ label: 'Usuários' }]} actions={<Button icon={Plus} onClick={() => { setErr(''); setEdit({ id: '', name: '', email: '', role: 'atendimento', active: true, avatarColor: colors[db.users.length % colors.length], lastAccess: new Date().toISOString() }); }}>Novo usuário</Button>} />
      <Card>
        <Table head={<><th>Usuário</th><th>Perfil</th><th>Último acesso</th><th>Status</th><th className="text-right">Ações</th></>}>
          {db.users.map((u) => (
            <tr key={u.id}>
              <td><div className="flex items-center gap-3"><Avatar name={u.name} color={u.avatarColor} /><div><p className="font-semibold">{u.name} {u.id === me.id && <span className="ml-1 rounded bg-royal-50 px-1.5 text-[10px] font-bold text-royal-700">VOCÊ</span>}</p><p className="text-xs text-ink-muted">{u.email}</p></div></div></td>
              <td><span className="rounded-md bg-grape-50 px-2 py-0.5 text-xs font-semibold text-grape-700">{ROLE_LABEL[u.role]}</span></td>
              <td className="text-ink-soft">{relativeTime(u.lastAccess)}</td>
              <td><Toggle checked={u.active} onChange={(v) => { if (u.id === me.id) return toast.error('Você não pode desativar o usuário ativo'); api.saveUser({ ...u, active: v }); toast.success(v ? 'Usuário ativado' : 'Usuário desativado'); }} /></td>
              <td className="text-right"><div className="flex justify-end gap-2"><Button size="sm" variant="outline" onClick={() => { setErr(''); setEdit(u); }}>Editar</Button>{u.id !== me.id && u.active && <Button size="sm" variant="secondary" onClick={() => { api.setAdminUser(u.id); toast.success(`Agora você é ${u.name}`, ROLE_LABEL[u.role]); }}>Entrar como</Button>}</div></td>
            </tr>
          ))}
        </Table>
      </Card>

      <Card className="mt-6">
        <CardHeader title="Matriz de permissões" subtitle="Menus visíveis por perfil" icon={ShieldCheck} />
        <div className="-mx-5 overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead><tr className="border-b border-slate-100 text-left text-[11px] uppercase tracking-wide text-ink-muted [&>th]:px-5 [&>th]:py-2"><th>Módulo</th>{roles.map((r) => <th key={r} className="text-center">{ROLE_LABEL[r]}</th>)}</tr></thead>
            <tbody className="divide-y divide-slate-50">
              {items.map((i) => (
                <tr key={i.key} className="[&>td]:px-5 [&>td]:py-2">
                  <td className="flex items-center gap-2 font-medium"><i.icon className="h-4 w-4 text-ink-muted" /> {i.label}</td>
                  {roles.map((r) => <td key={r} className="text-center">{canAccess(r, i.key) ? <Check className="mx-auto h-4 w-4 text-emerald-500" /> : <X className="mx-auto h-4 w-4 text-slate-300" />}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Editar usuário' : 'Novo usuário'} footer={<><Button variant="outline" onClick={() => setEdit(null)}>Cancelar</Button><Button onClick={save}>Salvar</Button></>}>
        {edit && (
          <div className="grid gap-4">
            <Field label="Nome" required><Input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
            <Field label="E-mail" required><Input type="email" value={edit.email} onChange={(e) => setEdit({ ...edit, email: e.target.value })} /></Field>
            <Field label="Perfil"><Select value={edit.role} onChange={(e) => setEdit({ ...edit, role: e.target.value as Role })}>{roles.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</Select></Field>
            <div className="flex flex-wrap gap-2">{colors.map((c) => <button key={c} type="button" aria-label="Cor do avatar" onClick={() => setEdit({ ...edit, avatarColor: c })} className={cls('h-8 w-8 rounded-full bg-gradient-to-br ring-offset-2', c, edit.avatarColor === c && 'ring-2 ring-royal-600')} />)}</div>
            {err && <p className="text-sm text-rose-600">{err}</p>}
          </div>
        )}
      </Modal>
    </div>
  );
}
