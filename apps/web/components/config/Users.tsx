'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { errorMessage, get, patch, post, put } from '@/lib/api';
import { fmtDateTime, USER_STATUS_LABELS, WEEKDAYS } from '@/lib/format';
import { useDepartments, useUsers } from '@/lib/queries';
import { useMe } from '@/lib/session';
import type { UserRow } from '@/lib/types';
import { Confirm, Dialog } from '../Dialog';
import { Icon } from '../Icon';
import { useToast } from '../Toast';
import { Avatar, ErrorBox, Loading, Presence } from '../ui';

export type Role = { id: string; key: string; name: string; permissions: string[]; system: boolean; _count: { users: number } };
export type Perm = { key: string; description: string };
export const useRoles = () => useQuery({ queryKey: ['roles'], queryFn: () => get<Role[]>('/roles') });
export const usePermissions = () => useQuery({ queryKey: ['permissions'], queryFn: () => get<Perm[]>('/permissions'), staleTime: Infinity });

export function Users() {
  const users = useUsers();
  const deps = useDepartments();
  const [edit, setEdit] = useState<UserRow | 'new' | null>(null);
  const [perm, setPerm] = useState<UserRow | null>(null);
  const [temp, setTemp] = useState<{ name: string; password: string } | null>(null);
  const [q, setQ] = useState('');
  if (users.isLoading) return <Loading />;
  if (users.error) return <ErrorBox error={users.error} />;
  const rows = (users.data ?? []).filter((u) => !q || `${u.displayName} ${u.fullName} ${u.email ?? ''}`.toLowerCase().includes(q.toLowerCase()));

  return (
    <section className="fv-card">
      <div className="fv-card-titulo">
        <h2>Usuários</h2>
        <div className="fv-acoes">
          <div className="fv-campo at-sem-margem"><input type="search" placeholder="Buscar usuário" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar usuário" /></div>
          <button className="fv-btn fv-prim" onClick={() => setEdit('new')}><Icon name="mais" />Novo usuário</button>
        </div>
      </div>
      <div className="fv-rolagem">
        <table className="fv-tabela">
          <thead><tr><th>Nome</th><th>Perfil</th><th>Departamentos</th><th>2FA</th><th>Último acesso</th><th /></tr></thead>
          <tbody>
            {rows.map((u) => (
              <tr key={u.id} className={u.active ? '' : 'at-inativo'}>
                <td>
                  <div className="at-pessoa"><Avatar name={u.displayName} size={32} /><div><strong>{u.displayName}</strong>{!u.active ? <span className="fv-tag at-ml">inativo</span> : null}<div className="fv-mudo">{u.email}</div></div></div>
                </td>
                <td>{u.role?.name}</td>
                <td>{u.departments.map((d) => <span key={d.departmentId} className="fv-tag at-mr">{deps.data?.find((x) => x.id === d.departmentId)?.code ?? '—'}{d.isSupervisor ? ' · sup.' : ''}</span>)}</td>
                <td>{u.totpEnabled ? <span className="fv-tag fv-ok">ativo</span> : <span className="fv-tag">—</span>}</td>
                <td><Presence status={u.status} /> <span className="fv-mudo">{USER_STATUS_LABELS[u.status] ?? u.status}</span><div className="fv-mudo">{fmtDateTime(u.lastLoginAt)}</div></td>
                <td><UserActions u={u} onEdit={() => setEdit(u)} onPerms={() => setPerm(u)} onTemp={(p) => setTemp({ name: u.displayName, password: p })} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {edit ? <UserForm user={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onCreated={(name, password) => setTemp({ name, password })} /> : null}
      {perm ? <PermsDialog user={perm} onClose={() => setPerm(null)} /> : null}
      <Dialog open={!!temp} onClose={() => setTemp(null)} title="Senha temporária" actions={<button className="fv-btn fv-prim" onClick={() => setTemp(null)}>Concluir</button>}>
        <p>Entregue a senha abaixo a <strong>{temp?.name}</strong> por um canal seguro. Ela será exibida <strong>somente agora</strong> e deverá ser trocada no primeiro acesso.</p>
        <div className="at-senha-temp"><code>{temp?.password}</code><button className="fv-btn fv-discreto" onClick={() => { navigator.clipboard.writeText(temp?.password ?? ''); }}><Icon name="copia" />Copiar</button></div>
      </Dialog>
    </section>
  );
}

function UserActions({ u, onEdit, onPerms, onTemp }: { u: UserRow; onEdit: () => void; onPerms: () => void; onTemp: (p: string) => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const me = useMe();
  const [confirm, setConfirm] = useState<null | 'deactivate' | 'reset-password' | 'reset-2fa' | 'revoke'>(null);
  const act = useMutation({
    mutationFn: (a: string) => post<any>(`/users/${u.id}/${a}`),
    onSuccess: (r, a) => {
      qc.invalidateQueries({ queryKey: ['users'] });
      setConfirm(null);
      if (a === 'reset-password') onTemp(r.temporaryPassword);
      else if (a === 'deactivate') toast(r.returnedTickets ? `Usuário desativado. ${r.returnedTickets} protocolo(s) voltaram para a fila.` : 'Usuário desativado.');
      else toast('Feito.');
    },
    onError: (e) => toast(errorMessage(e), 'erro'),
  });
  const texts = {
    deactivate: ['Desativar usuário', `${u.displayName} perderá o acesso imediatamente e os protocolos em andamento voltarão para a fila do departamento. O histórico é mantido.`],
    'reset-password': ['Redefinir senha', `Uma senha temporária será gerada e todas as sessões de ${u.displayName} serão encerradas.`],
    'reset-2fa': ['Redefinir verificação em duas etapas', `${u.displayName} precisará configurar o aplicativo autenticador novamente no próximo acesso.`],
    revoke: ['Encerrar sessões', `Todas as sessões abertas de ${u.displayName} serão encerradas.`],
  } as const;
  const self = u.id === me.id;
  return (
    <div className="at-tabela-acoes">
      <button className="fv-btn fv-discreto at-btn-ic" title="Editar" aria-label={`Editar ${u.displayName}`} onClick={onEdit}><Icon name="x-editar" /></button>
      <details className="at-pop-ancora at-details">
        <summary className="fv-btn fv-discreto at-btn-ic" aria-label="Mais ações"><Icon name="x-mais-vert" /></summary>
        <div className="at-pop at-menu" role="menu" onClick={(e) => { (e.currentTarget.parentElement as HTMLDetailsElement).open = false; }}>
          <button onClick={onPerms}><Icon name="chave" />Permissões individuais</button>
          {u.active ? (
            <>
              <button onClick={() => setConfirm('reset-password')}><Icon name="x-cadeado" />Redefinir senha</button>
              {u.totpEnabled ? <button onClick={() => setConfirm('reset-2fa')}><Icon name="escudo" />Redefinir 2FA</button> : null}
              <button onClick={() => setConfirm('revoke')}><Icon name="sair" />Encerrar sessões</button>
              {!self ? <button className="at-perigo" onClick={() => setConfirm('deactivate')}><Icon name="fechar" />Desativar</button> : null}
            </>
          ) : <button onClick={() => act.mutate('activate')}><Icon name="ok" />Reativar</button>}
        </div>
      </details>
      {confirm ? (
        <Confirm open onClose={() => setConfirm(null)} title={texts[confirm][0]} text={texts[confirm][1]} danger={confirm === 'deactivate'} busy={act.isPending}
          onConfirm={() => act.mutate(confirm === 'revoke' ? 'sessions/revoke' : confirm)} />
      ) : null}
    </div>
  );
}

type DeptLink = { departmentId: string; isSupervisor: boolean; specialties: string[] };

function UserForm({ user, onClose, onCreated }: { user: UserRow | null; onClose: () => void; onCreated: (name: string, pwd: string) => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const roles = useRoles();
  const deps = useDepartments();
  const [f, setF] = useState({
    fullName: user?.fullName ?? '', displayName: user?.displayName ?? '', email: user?.email ?? '', jobTitle: user?.jobTitle ?? '', roleId: user?.roleId ?? '',
    primaryDepartmentId: user?.primaryDepartmentId ?? '', maxConcurrentTickets: user?.maxConcurrentTickets ?? 10, signature: user?.signature ?? '',
  });
  const [links, setLinks] = useState<DeptLink[]>(user?.departments.map((d) => ({ ...d, specialties: d.specialties ?? [] })) ?? []);
  const [schedule, setSchedule] = useState(user?.workSchedule ?? []);
  const save = useMutation({
    mutationFn: () => {
      const body = { ...f, jobTitle: f.jobTitle || null, signature: f.signature || null, primaryDepartmentId: f.primaryDepartmentId || null, departments: links, workSchedule: schedule.length ? schedule : null };
      return user ? patch(`/users/${user.id}`, body) : post<{ id: string; temporaryPassword: string }>('/users', body);
    },
    onSuccess: (r: any) => {
      qc.invalidateQueries({ queryKey: ['users'] });
      qc.invalidateQueries({ queryKey: ['departments'] });
      onClose();
      if (!user && r?.temporaryPassword) onCreated(f.displayName, r.temporaryPassword);
      else toast('Usuário atualizado.');
    },
    onError: (e) => toast(errorMessage(e), 'erro'),
  });
  const toggleDept = (id: string, on: boolean) => setLinks(on ? [...links, { departmentId: id, isSupervisor: false, specialties: [] }] : links.filter((l) => l.departmentId !== id));
  const setLink = (id: string, p: Partial<DeptLink>) => setLinks(links.map((l) => (l.departmentId === id ? { ...l, ...p } : l)));

  return (
    <Dialog open onClose={onClose} wide title={user ? `Editar ${user.displayName}` : 'Novo usuário'}
      actions={<><button className="fv-btn" onClick={onClose}>Cancelar</button><button className={`fv-btn fv-prim${save.isPending ? ' fv-carregando' : ''}`} form="user-form">Salvar</button></>}>
      <form id="user-form" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <div className="at-form-grade">
          <div className="fv-campo"><label htmlFor="u-fn">Nome completo</label><input id="u-fn" required minLength={3} value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} /></div>
          <div className="fv-campo"><label htmlFor="u-dn">Nome de exibição</label><input id="u-dn" required minLength={2} value={f.displayName} onChange={(e) => setF({ ...f, displayName: e.target.value })} /><div className="fv-ajuda">Usado na identificação enviada ao cliente.</div></div>
          <div className="fv-campo"><label htmlFor="u-em">E-mail</label><input id="u-em" type="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></div>
          <div className="fv-campo"><label htmlFor="u-jt">Cargo</label><input id="u-jt" value={f.jobTitle} onChange={(e) => setF({ ...f, jobTitle: e.target.value })} /></div>
          <div className="fv-campo"><label htmlFor="u-r">Perfil de acesso</label><select id="u-r" required value={f.roleId} onChange={(e) => setF({ ...f, roleId: e.target.value })}><option value="">Selecione</option>{roles.data?.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></div>
          <div className="fv-campo"><label htmlFor="u-mx">Máximo de atendimentos simultâneos</label><input id="u-mx" type="number" min={1} max={200} value={f.maxConcurrentTickets} onChange={(e) => setF({ ...f, maxConcurrentTickets: Number(e.target.value) })} /></div>
        </div>
        <div className="fv-campo">
          <span className="fv-rotulo">Departamentos</span>
          <div className="at-lista-dept">
            {deps.data?.filter((d) => d.active).map((d) => {
              const l = links.find((x) => x.departmentId === d.id);
              return (
                <div key={d.id} className="at-linha-dept">
                  <label className="fv-check"><input type="checkbox" checked={!!l} onChange={(e) => toggleDept(d.id, e.target.checked)} />{d.name}</label>
                  {l ? (
                    <>
                      <label className="fv-check"><input type="radio" name="primary" checked={f.primaryDepartmentId === d.id} onChange={() => setF({ ...f, primaryDepartmentId: d.id })} />Principal</label>
                      <label className="fv-check"><input type="checkbox" checked={l.isSupervisor} onChange={(e) => setLink(d.id, { isSupervisor: e.target.checked })} />Supervisor</label>
                      <input className="at-especialidades" placeholder="Especialidades (separadas por vírgula)" value={l.specialties.join(', ')} onChange={(e) => setLink(d.id, { specialties: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) })} aria-label={`Especialidades em ${d.name}`} />
                    </>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>
        <div className="fv-campo"><label htmlFor="u-sg">Assinatura personalizada (opcional)</label><input id="u-sg" maxLength={500} value={f.signature} onChange={(e) => setF({ ...f, signature: e.target.value })} placeholder="Em branco: usa o formato da organização" /></div>
        <div className="fv-campo">
          <span className="fv-rotulo">Escala de trabalho (opcional)</span>
          <div className="fv-ajuda at-mb">Fora da escala o atendente não recebe distribuição automática. Em branco: segue o expediente do departamento.</div>
          <Intervals value={schedule} onChange={setSchedule} />
        </div>
      </form>
    </Dialog>
  );
}

export function Intervals({ value, onChange }: { value: { weekday: number; start: string; end: string }[]; onChange: (v: { weekday: number; start: string; end: string }[]) => void }) {
  return (
    <div className="at-intervalos">
      {value.map((it, i) => (
        <div key={i} className="at-intervalo">
          <select value={it.weekday} onChange={(e) => onChange(value.map((x, j) => (j === i ? { ...x, weekday: Number(e.target.value) } : x)))} aria-label="Dia da semana">{WEEKDAYS.map((w, k) => <option key={k} value={k}>{w}</option>)}</select>
          <input type="time" value={it.start} onChange={(e) => onChange(value.map((x, j) => (j === i ? { ...x, start: e.target.value } : x)))} aria-label="Início" />
          <span>às</span>
          <input type="time" value={it.end} onChange={(e) => onChange(value.map((x, j) => (j === i ? { ...x, end: e.target.value } : x)))} aria-label="Fim" />
          <button type="button" className="fv-btn fv-discreto at-btn-ic" aria-label="Remover intervalo" onClick={() => onChange(value.filter((_, j) => j !== i))}><Icon name="x-lixeira" /></button>
        </div>
      ))}
      <div className="fv-acoes">
        <button type="button" className="fv-btn fv-discreto" onClick={() => onChange([...value, { weekday: 1, start: '08:00', end: '18:00' }])}><Icon name="mais" />Intervalo</button>
        {value.length === 0 ? <button type="button" className="fv-btn fv-discreto" onClick={() => onChange([1, 2, 3, 4, 5].flatMap((d) => [{ weekday: d, start: '08:00', end: '12:00' }, { weekday: d, start: '13:00', end: '18:00' }]))}>Preencher seg–sex 8h–18h</button> : null}
      </div>
    </div>
  );
}

function PermsDialog({ user, onClose }: { user: UserRow; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const perms = usePermissions();
  const roles = useRoles();
  const role = roles.data?.find((r) => r.id === user.roleId);
  const [extra, setExtra] = useState(user.extraPermissions ?? []);
  const [denied, setDenied] = useState(user.deniedPermissions ?? []);
  const save = useMutation({ mutationFn: () => put(`/users/${user.id}/permissions`, { extra, denied }), onSuccess: () => { qc.invalidateQueries({ queryKey: ['users'] }); toast('Permissões atualizadas.'); onClose(); }, onError: (e) => toast(errorMessage(e), 'erro') });
  return (
    <Dialog open onClose={onClose} wide title={`Permissões de ${user.displayName}`} actions={<><button className="fv-btn" onClick={onClose}>Cancelar</button><button className={`fv-btn fv-prim${save.isPending ? ' fv-carregando' : ''}`} onClick={() => save.mutate()}>Salvar</button></>}>
      <p className="fv-mudo">Perfil: <strong>{role?.name}</strong>. Ajustes individuais prevalecem sobre o perfil.</p>
      <table className="fv-tabela">
        <thead><tr><th>Permissão</th><th>Perfil</th><th>Ajuste</th></tr></thead>
        <tbody>
          {perms.data?.map((p) => {
            const fromRole = role?.permissions.includes(p.key);
            const v = denied.includes(p.key) ? 'deny' : extra.includes(p.key) ? 'grant' : '';
            return (
              <tr key={p.key}>
                <td>{p.description}<div className="fv-mudo"><code>{p.key}</code></div></td>
                <td>{fromRole ? <Icon name="x-check" title="Concedida pelo perfil" /> : '—'}</td>
                <td>
                  <select value={v} aria-label={`Ajuste para ${p.description}`} onChange={(e) => {
                    setExtra(e.target.value === 'grant' ? [...extra.filter((x) => x !== p.key), p.key] : extra.filter((x) => x !== p.key));
                    setDenied(e.target.value === 'deny' ? [...denied.filter((x) => x !== p.key), p.key] : denied.filter((x) => x !== p.key));
                  }}>
                    <option value="">Seguir o perfil</option>
                    <option value="grant">Conceder</option>
                    <option value="deny">Negar</option>
                  </select>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Dialog>
  );
}
