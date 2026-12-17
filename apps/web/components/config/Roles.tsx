'use client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { errorMessage, patch, post } from '@/lib/api';
import { Dialog } from '../Dialog';
import { Icon } from '../Icon';
import { useToast } from '../Toast';
import { ErrorBox, Loading } from '../ui';
import { type Role, usePermissions, useRoles } from './Users';

export function Roles() {
  const roles = useRoles();
  const [edit, setEdit] = useState<Role | 'new' | null>(null);
  if (roles.isLoading) return <Loading />;
  if (roles.error) return <ErrorBox error={roles.error} />;
  return (
    <section className="fv-card">
      <div className="fv-card-titulo"><h2>Perfis de acesso</h2><button className="fv-btn fv-prim" onClick={() => setEdit('new')}><Icon name="mais" />Novo perfil</button></div>
      <table className="fv-tabela">
        <thead><tr><th>Perfil</th><th>Permissões</th><th>Usuários</th><th /></tr></thead>
        <tbody>
          {roles.data!.map((r) => (
            <tr key={r.id}>
              <td><strong>{r.name}</strong>{r.system ? <span className="fv-tag at-ml">padrão</span> : null}</td>
              <td>{r.permissions.length}</td>
              <td>{r._count.users}</td>
              <td className="at-tabela-acoes"><button className="fv-btn fv-discreto at-btn-ic" aria-label={`Editar ${r.name}`} onClick={() => setEdit(r)}><Icon name="x-editar" /></button></td>
            </tr>
          ))}
        </tbody>
      </table>
      {edit ? <RoleForm role={edit === 'new' ? null : edit} onClose={() => setEdit(null)} /> : null}
    </section>
  );
}

function RoleForm({ role, onClose }: { role: Role | null; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const perms = usePermissions();
  const [name, setName] = useState(role?.name ?? '');
  const [sel, setSel] = useState<string[]>(role?.permissions ?? []);
  const locked = role?.key === 'admin';
  const save = useMutation({
    mutationFn: () => (role ? patch(`/roles/${role.id}`, locked ? { name } : { name, permissions: sel }) : post('/roles', { name, permissions: sel })),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['roles'] }); toast('Perfil salvo.'); onClose(); },
    onError: (e) => toast(errorMessage(e), 'erro'),
  });
  return (
    <Dialog open onClose={onClose} title={role ? `Perfil: ${role.name}` : 'Novo perfil'} wide actions={<><button className="fv-btn" onClick={onClose}>Cancelar</button><button className={`fv-btn fv-prim${save.isPending ? ' fv-carregando' : ''}`} form="role-form">Salvar</button></>}>
      <form id="role-form" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <div className="fv-campo"><label htmlFor="r-n">Nome</label><input id="r-n" required minLength={2} maxLength={60} value={name} onChange={(e) => setName(e.target.value)} /></div>
        {locked ? <div className="fv-msg fv-info"><Icon name="info" /><span>O perfil Administrador sempre possui todas as permissões.</span></div> : null}
        <div className="at-perm-lista">
          {perms.data?.map((p) => (
            <label key={p.key} className="fv-check">
              <input type="checkbox" disabled={locked} checked={locked || sel.includes(p.key)} onChange={(e) => setSel(e.target.checked ? [...sel, p.key] : sel.filter((x) => x !== p.key))} />
              <span>{p.description} <code className="fv-mudo">{p.key}</code></span>
            </label>
          ))}
        </div>
      </form>
    </Dialog>
  );
}
