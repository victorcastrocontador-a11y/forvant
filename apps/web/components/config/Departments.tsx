'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { errorMessage, get, patch, post, put } from '@/lib/api';
import { DISTRIBUTION_LABELS } from '@/lib/format';
import { useDepartments, useUsers } from '@/lib/queries';
import { useCan, useMe } from '@/lib/session';
import type { Department } from '@/lib/types';
import { Dialog } from '../Dialog';
import { Icon } from '../Icon';
import { useToast } from '../Toast';
import { ErrorBox, Loading, Presence } from '../ui';

export function Departments() {
  const deps = useDepartments();
  const can = useCan();
  const me = useMe();
  const [edit, setEdit] = useState<Department | 'new' | null>(null);
  const [members, setMembers] = useState<Department | null>(null);
  if (deps.isLoading) return <Loading />;
  if (deps.error) return <ErrorBox error={deps.error} />;
  const admin = can('department.manage');
  const list = deps.data!.filter((d) => admin || me.supervisedDepartmentIds.includes(d.id));
  return (
    <section className="fv-card">
      <div className="fv-card-titulo"><h2>Departamentos</h2>{admin ? <button className="fv-btn fv-prim" onClick={() => setEdit('new')}><Icon name="mais" />Novo departamento</button> : null}</div>
      <table className="fv-tabela">
        <thead><tr><th>Departamento</th><th>Distribuição</th><th>Equipe</th><th /></tr></thead>
        <tbody>
          {list.map((d) => (
            <tr key={d.id} className={d.active ? '' : 'at-inativo'}>
              <td><strong>{d.name}</strong> <span className="fv-mudo">{d.code}</span>{d.isDefault ? <span className="fv-tag fv-info at-ml">padrão</span> : null}{d.isDirectorate ? <span className="fv-tag at-ml">diretoria</span> : null}{!d.active ? <span className="fv-tag at-ml">inativo</span> : null}</td>
              <td>{DISTRIBUTION_LABELS[d.distributionMode] ?? d.distributionMode}</td>
              <td>{d.members.filter((m) => m.user.active).length} pessoa(s) · {d.members.filter((m) => m.user.active && m.user.status === 'online').length} disponível(is)</td>
              <td className="at-tabela-acoes">
                <button className="fv-btn fv-discreto" onClick={() => setMembers(d)}><Icon name="pessoas" />Equipe</button>
                {admin ? <button className="fv-btn fv-discreto at-btn-ic" aria-label={`Editar ${d.name}`} onClick={() => setEdit(d)}><Icon name="x-editar" /></button> : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {edit ? <DeptForm dept={edit === 'new' ? null : edit} onClose={() => setEdit(null)} /> : null}
      {members ? <MembersDialog dept={members} onClose={() => setMembers(null)} /> : null}
    </section>
  );
}

function DeptForm({ dept, onClose }: { dept: Department | null; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const bh = useQuery({ queryKey: ['business-hours'], queryFn: () => get<{ id: string; name: string }[]>('/business-hours') });
  const [f, setF] = useState({
    name: dept?.name ?? '', code: dept?.code ?? '', description: dept?.description ?? '', distributionMode: dept?.distributionMode ?? 'least_active',
    businessHoursId: dept?.businessHoursId ?? '', isDefault: dept?.isDefault ?? false, isDirectorate: dept?.isDirectorate ?? false, sortOrder: dept?.sortOrder ?? 0, active: dept?.active ?? true,
  });
  const save = useMutation({
    mutationFn: () => { const b = { ...f, description: f.description || null, businessHoursId: f.businessHoursId || null }; return dept ? patch(`/departments/${dept.id}`, b) : post('/departments', b); },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['departments'] }); toast('Departamento salvo.'); onClose(); },
    onError: (e) => toast(errorMessage(e), 'erro'),
  });
  return (
    <Dialog open onClose={onClose} title={dept ? `Editar ${dept.name}` : 'Novo departamento'} actions={<><button className="fv-btn" onClick={onClose}>Cancelar</button><button className={`fv-btn fv-prim${save.isPending ? ' fv-carregando' : ''}`} form="dept-form">Salvar</button></>}>
      <form id="dept-form" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <div className="at-form-grade">
          <div className="fv-campo"><label htmlFor="d-n">Nome</label><input id="d-n" required minLength={2} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
          <div className="fv-campo"><label htmlFor="d-c">Sigla</label><input id="d-c" required minLength={2} maxLength={10} value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })} /></div>
        </div>
        <div className="fv-campo"><label htmlFor="d-de">Descrição</label><input id="d-de" maxLength={500} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></div>
        <div className="at-form-grade">
          <div className="fv-campo"><label htmlFor="d-dm">Distribuição</label><select id="d-dm" value={f.distributionMode} onChange={(e) => setF({ ...f, distributionMode: e.target.value })}>{Object.entries(DISTRIBUTION_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
          <div className="fv-campo"><label htmlFor="d-bh">Expediente</label><select id="d-bh" value={f.businessHoursId} onChange={(e) => setF({ ...f, businessHoursId: e.target.value })}><option value="">Padrão da organização</option>{bh.data?.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></div>
          <div className="fv-campo"><label htmlFor="d-o">Ordem no menu</label><input id="d-o" type="number" value={f.sortOrder} onChange={(e) => setF({ ...f, sortOrder: Number(e.target.value) })} /></div>
        </div>
        <label className="fv-check"><input type="checkbox" checked={f.isDefault} onChange={(e) => setF({ ...f, isDefault: e.target.checked })} />Departamento padrão (recebe quando o cliente não escolhe)</label>
        <label className="fv-check at-mt"><input type="checkbox" checked={f.isDirectorate} onChange={(e) => setF({ ...f, isDirectorate: e.target.checked })} />Diretoria (visível apenas por transferência)</label>
        {dept ? <label className="fv-check at-mt"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />Ativo</label> : null}
      </form>
    </Dialog>
  );
}

function MembersDialog({ dept, onClose }: { dept: Department; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const users = useUsers();
  const can = useCan();
  const [rows, setRows] = useState(dept.members.map((m) => ({ userId: m.userId, isSupervisor: m.isSupervisor, specialties: m.specialties })));
  const [add, setAdd] = useState('');
  const save = useMutation({ mutationFn: () => put(`/departments/${dept.id}/members`, rows), onSuccess: () => { qc.invalidateQueries({ queryKey: ['departments'] }); qc.invalidateQueries({ queryKey: ['users'] }); toast('Equipe atualizada.'); onClose(); }, onError: (e) => toast(errorMessage(e), 'erro') });
  const user = (id: string) => users.data?.find((u) => u.id === id);
  const available = users.data?.filter((u) => u.active && !rows.some((r) => r.userId === u.id)) ?? [];
  return (
    <Dialog open wide onClose={onClose} title={`Equipe — ${dept.name}`} actions={<><button className="fv-btn" onClick={onClose}>Cancelar</button><button className={`fv-btn fv-prim${save.isPending ? ' fv-carregando' : ''}`} onClick={() => save.mutate()}>Salvar</button></>}>
      <table className="fv-tabela">
        <thead><tr><th>Pessoa</th><th>Supervisor</th><th>Especialidades</th><th /></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.userId}>
              <td><Presence status={user(r.userId)?.status ?? 'offline'} /> {user(r.userId)?.displayName ?? dept.members.find((m) => m.userId === r.userId)?.user.displayName}</td>
              <td><input type="checkbox" aria-label="Supervisor" disabled={!can('department.manage')} checked={r.isSupervisor} onChange={(e) => setRows(rows.map((x) => (x.userId === r.userId ? { ...x, isSupervisor: e.target.checked } : x)))} /></td>
              <td><input className="at-especialidades" aria-label="Especialidades" value={r.specialties.join(', ')} placeholder="Ex.: Simples Nacional, eSocial" onChange={(e) => setRows(rows.map((x) => (x.userId === r.userId ? { ...x, specialties: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) } : x)))} /></td>
              <td className="at-tabela-acoes"><button className="fv-btn fv-discreto at-btn-ic" aria-label="Remover da equipe" onClick={() => setRows(rows.filter((x) => x.userId !== r.userId))}><Icon name="x-lixeira" /></button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="fv-acoes at-mt">
        <select value={add} onChange={(e) => setAdd(e.target.value)} aria-label="Adicionar pessoa"><option value="">Adicionar pessoa…</option>{available.map((u) => <option key={u.id} value={u.id}>{u.displayName}</option>)}</select>
        <button className="fv-btn" disabled={!add} onClick={() => { setRows([...rows, { userId: add, isSupervisor: false, specialties: [] }]); setAdd(''); }}><Icon name="mais" />Adicionar</button>
      </div>
      <p className="fv-ajuda at-mt">A especialidade é usada na distribuição “por especialidade” (assunto do protocolo).</p>
    </Dialog>
  );
}
