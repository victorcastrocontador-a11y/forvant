'use client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { del, errorMessage, patch, post } from '@/lib/api';
import { deptName, useDepartments, useQuickReplies } from '@/lib/queries';
import { useCan, useMe } from '@/lib/session';
import type { QuickReply } from '@/lib/types';
import { Confirm, Dialog } from '../Dialog';
import { Icon } from '../Icon';
import { useToast } from '../Toast';
import { Empty, ErrorBox, Loading } from '../ui';

export function QuickReplies() {
  const q = useQuickReplies();
  const deps = useDepartments();
  const can = useCan();
  const me = useMe();
  const qc = useQueryClient();
  const toast = useToast();
  const [edit, setEdit] = useState<QuickReply | 'new' | null>(null);
  const [rm, setRm] = useState<QuickReply | null>(null);
  const remove = useMutation({ mutationFn: (id: string) => del(`/quick-replies/${id}`), onSuccess: () => { qc.invalidateQueries({ queryKey: ['quick-replies'] }); setRm(null); toast('Resposta excluída.'); }, onError: (e) => toast(errorMessage(e), 'erro') });
  const canManage = (deptId: string | null) => can('quickreply.manage') && (can('settings.manage') || (!!deptId && me.supervisedDepartmentIds.includes(deptId)));
  const canCreate = can('quickreply.manage') && (can('settings.manage') || me.supervisedDepartmentIds.length > 0);
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} />;
  return (
    <section className="fv-card">
      <div className="fv-card-titulo"><h2>Respostas rápidas</h2>{canCreate ? <button className="fv-btn fv-prim" onClick={() => setEdit('new')}><Icon name="mais" />Nova resposta</button> : null}</div>
      <p className="fv-mudo">No atendimento, digite <code>/</code> seguido do atalho. As variáveis são preenchidas com os dados do protocolo.</p>
      {!q.data!.length ? <Empty icon="x-raio" title="Nenhuma resposta cadastrada" /> : (
        <table className="fv-tabela">
          <thead><tr><th>Atalho</th><th>Título</th><th>Departamento</th><th /></tr></thead>
          <tbody>{q.data!.map((r) => (
            <tr key={r.id}>
              <td><code>/{r.shortcut}</code></td>
              <td>{r.title}<div className="fv-mudo at-trunca">{r.body}</div></td>
              <td>{r.departmentId ? deptName(deps.data, r.departmentId) : 'Todos'}</td>
              <td className="at-tabela-acoes">{canManage(r.departmentId) ? <>
                <button className="fv-btn fv-discreto at-btn-ic" aria-label={`Editar ${r.title}`} onClick={() => setEdit(r)}><Icon name="x-editar" /></button>
                <button className="fv-btn fv-discreto at-btn-ic" aria-label={`Excluir ${r.title}`} onClick={() => setRm(r)}><Icon name="x-lixeira" /></button>
              </> : null}</td>
            </tr>
          ))}</tbody>
        </table>
      )}
      {edit ? <QRForm qr={edit === 'new' ? null : edit} onClose={() => setEdit(null)} /> : null}
      <Confirm open={!!rm} onClose={() => setRm(null)} title="Excluir resposta" text={`Excluir /${rm?.shortcut}?`} danger confirmLabel="Excluir" busy={remove.isPending} onConfirm={() => rm && remove.mutate(rm.id)} />
    </section>
  );
}

function QRForm({ qr, onClose }: { qr: QuickReply | null; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const deps = useDepartments();
  const can = useCan();
  const me = useMe();
  const allowed = deps.data?.filter((d) => can('settings.manage') || me.supervisedDepartmentIds.includes(d.id)) ?? [];
  const [f, setF] = useState({ shortcut: qr?.shortcut ?? '', title: qr?.title ?? '', body: qr?.body ?? '', departmentId: qr?.departmentId ?? (can('settings.manage') ? '' : allowed[0]?.id ?? '') });
  const save = useMutation({
    mutationFn: () => { const b = { ...f, departmentId: f.departmentId || null }; return qr ? patch(`/quick-replies/${qr.id}`, b) : post('/quick-replies', b); },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['quick-replies'] }); toast('Resposta salva.'); onClose(); },
    onError: (e) => toast(errorMessage(e), 'erro'),
  });
  return (
    <Dialog open onClose={onClose} title={qr ? 'Editar resposta rápida' : 'Nova resposta rápida'} actions={<><button className="fv-btn" onClick={onClose}>Cancelar</button><button className={`fv-btn fv-prim${save.isPending ? ' fv-carregando' : ''}`} form="qr-form">Salvar</button></>}>
      <form id="qr-form" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <div className="at-form-grade">
          <div className="fv-campo"><label htmlFor="q-s">Atalho</label><input id="q-s" required pattern="[a-z0-9_\-]{2,30}" value={f.shortcut} onChange={(e) => setF({ ...f, shortcut: e.target.value.toLowerCase() })} placeholder="ex.: das" /><div className="fv-ajuda">Letras minúsculas, números, - ou _.</div></div>
          <div className="fv-campo"><label htmlFor="q-d">Departamento</label><select id="q-d" value={f.departmentId} onChange={(e) => setF({ ...f, departmentId: e.target.value })}>{can('settings.manage') ? <option value="">Todos</option> : null}{allowed.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></div>
        </div>
        <div className="fv-campo"><label htmlFor="q-t">Título</label><input id="q-t" required minLength={2} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></div>
        <div className="fv-campo"><label htmlFor="q-b">Texto</label><textarea id="q-b" required rows={6} maxLength={4096} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /><div className="fv-ajuda">Variáveis: {'{{cliente.primeiro_nome}}'}, {'{{empresa.nome}}'}, {'{{protocolo}}'}, {'{{atendente.nome}}'}, {'{{prazo}}'}…</div></div>
      </form>
    </Dialog>
  );
}
