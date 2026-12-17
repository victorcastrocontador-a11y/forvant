'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { del, errorMessage, get, patch, post } from '@/lib/api';
import { fmtMinutes, PRIORITY_LABELS, STATUS_LABELS } from '@/lib/format';
import { deptName, useDepartments } from '@/lib/queries';
import { Confirm, Dialog } from '../Dialog';
import { Icon } from '../Icon';
import { useToast } from '../Toast';
import { Empty, ErrorBox, Loading } from '../ui';

type Sla = { id: string; name: string; departmentId: string | null; requestType: string | null; priority: string | null; firstResponseMinutes: number; resolutionMinutes: number; businessHoursOnly: boolean; pauseStatuses: string[]; active: boolean };
const PAUSE = ['awaiting_customer', 'scheduled', 'awaiting_internal'];

export function SlaPolicies() {
  const q = useQuery({ queryKey: ['sla-policies'], queryFn: () => get<Sla[]>('/sla-policies') });
  const deps = useDepartments();
  const qc = useQueryClient();
  const [edit, setEdit] = useState<Sla | 'new' | null>(null);
  const [rm, setRm] = useState<Sla | null>(null);
  const off = useMutation({ mutationFn: (id: string) => del(`/sla-policies/${id}`), onSuccess: () => { qc.invalidateQueries({ queryKey: ['sla-policies'] }); setRm(null); } });
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} />;
  return (
    <section className="fv-card">
      <div className="fv-card-titulo"><h2>Políticas de prazo (SLA)</h2><button className="fv-btn fv-prim" onClick={() => setEdit('new')}><Icon name="mais" />Nova política</button></div>
      <p className="fv-mudo">A política mais específica vale para o protocolo (departamento + prioridade + tipo de solicitação). Sem política, não há prazo.</p>
      {!q.data!.length ? <Empty icon="relogio" title="Nenhuma política cadastrada" /> : (
        <table className="fv-tabela">
          <thead><tr><th>Política</th><th>Aplica-se a</th><th>1ª resposta</th><th>Solução</th><th /></tr></thead>
          <tbody>{q.data!.map((s) => (
            <tr key={s.id} className={s.active ? '' : 'at-inativo'}>
              <td><strong>{s.name}</strong>{!s.active ? <span className="fv-tag at-ml">inativa</span> : null}<div className="fv-mudo">{s.businessHoursOnly ? 'Horas úteis' : 'Horas corridas'}</div></td>
              <td>{s.departmentId ? deptName(deps.data, s.departmentId) : 'Todos os departamentos'}{s.priority ? ` · ${PRIORITY_LABELS[s.priority]}` : ''}{s.requestType ? ` · ${s.requestType}` : ''}</td>
              <td>{fmtMinutes(s.firstResponseMinutes)}</td>
              <td>{fmtMinutes(s.resolutionMinutes)}</td>
              <td className="at-tabela-acoes">
                <button className="fv-btn fv-discreto at-btn-ic" aria-label={`Editar ${s.name}`} onClick={() => setEdit(s)}><Icon name="x-editar" /></button>
                {s.active ? <button className="fv-btn fv-discreto at-btn-ic" aria-label={`Desativar ${s.name}`} onClick={() => setRm(s)}><Icon name="x-lixeira" /></button> : null}
              </td>
            </tr>
          ))}</tbody>
        </table>
      )}
      {edit ? <SlaForm sla={edit === 'new' ? null : edit} onClose={() => setEdit(null)} /> : null}
      <Confirm open={!!rm} onClose={() => setRm(null)} title="Desativar política" text="Protocolos novos deixarão de usar esta política. Os prazos já calculados são mantidos." busy={off.isPending} onConfirm={() => rm && off.mutate(rm.id)} confirmLabel="Desativar" />
    </section>
  );
}

function SlaForm({ sla, onClose }: { sla: Sla | null; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const deps = useDepartments();
  const [f, setF] = useState({
    name: sla?.name ?? '', departmentId: sla?.departmentId ?? '', priority: sla?.priority ?? '', requestType: sla?.requestType ?? '',
    firstH: (sla?.firstResponseMinutes ?? 60) / 60, resH: (sla?.resolutionMinutes ?? 1440) / 60, businessHoursOnly: sla?.businessHoursOnly ?? true,
    pauseStatuses: sla?.pauseStatuses ?? ['awaiting_customer', 'scheduled'], active: sla?.active ?? true,
  });
  const save = useMutation({
    mutationFn: () => {
      const b = { name: f.name, departmentId: f.departmentId || null, priority: f.priority || null, requestType: f.requestType || null, firstResponseMinutes: Math.round(f.firstH * 60), resolutionMinutes: Math.round(f.resH * 60), businessHoursOnly: f.businessHoursOnly, pauseStatuses: f.pauseStatuses, active: f.active };
      return sla ? patch(`/sla-policies/${sla.id}`, b) : post('/sla-policies', b);
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['sla-policies'] }); toast('Política salva.'); onClose(); },
    onError: (e) => toast(errorMessage(e), 'erro'),
  });
  return (
    <Dialog open onClose={onClose} title={sla ? `Editar ${sla.name}` : 'Nova política de SLA'} actions={<><button className="fv-btn" onClick={onClose}>Cancelar</button><button className={`fv-btn fv-prim${save.isPending ? ' fv-carregando' : ''}`} form="sla-form">Salvar</button></>}>
      <form id="sla-form" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <div className="fv-campo"><label htmlFor="s-n">Nome</label><input id="s-n" required minLength={2} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
        <div className="at-form-grade">
          <div className="fv-campo"><label htmlFor="s-d">Departamento</label><select id="s-d" value={f.departmentId} onChange={(e) => setF({ ...f, departmentId: e.target.value })}><option value="">Todos</option>{deps.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></div>
          <div className="fv-campo"><label htmlFor="s-p">Prioridade</label><select id="s-p" value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })}><option value="">Todas</option>{Object.entries(PRIORITY_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
          <div className="fv-campo"><label htmlFor="s-f">Primeira resposta (horas)</label><input id="s-f" type="number" min={0.25} step={0.25} required value={f.firstH} onChange={(e) => setF({ ...f, firstH: Number(e.target.value) })} /></div>
          <div className="fv-campo"><label htmlFor="s-r">Solução (horas)</label><input id="s-r" type="number" min={0.25} step={0.25} required value={f.resH} onChange={(e) => setF({ ...f, resH: Number(e.target.value) })} /></div>
        </div>
        <div className="fv-campo"><label htmlFor="s-t">Tipo de solicitação (opcional)</label><input id="s-t" value={f.requestType} onChange={(e) => setF({ ...f, requestType: e.target.value })} placeholder="Ex.: Emissão de guia" /></div>
        <label className="fv-check"><input type="checkbox" checked={f.businessHoursOnly} onChange={(e) => setF({ ...f, businessHoursOnly: e.target.checked })} />Contar somente horas úteis (expediente)</label>
        <div className="fv-campo at-mt"><span className="fv-rotulo">Pausar o prazo enquanto o protocolo estiver</span>
          <div className="fv-chips">{PAUSE.map((p) => { const on = f.pauseStatuses.includes(p); return <button type="button" key={p} className="fv-chip" aria-pressed={on} onClick={() => setF({ ...f, pauseStatuses: on ? f.pauseStatuses.filter((x) => x !== p) : [...f.pauseStatuses, p] })}>{STATUS_LABELS[p]}</button>; })}</div>
        </div>
        {sla ? <label className="fv-check"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />Ativa</label> : null}
      </form>
    </Dialog>
  );
}
