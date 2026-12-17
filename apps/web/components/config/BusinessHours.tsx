'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { del, errorMessage, get, patch, post } from '@/lib/api';
import { fmtDate } from '@/lib/format';
import { deptName, useDepartments } from '@/lib/queries';
import { Confirm, Dialog } from '../Dialog';
import { Icon } from '../Icon';
import { useToast } from '../Toast';
import { Empty, ErrorBox, Loading } from '../ui';
import { Intervals } from './Users';

type Iv = { weekday: number; start: string; end: string };
type BH = { id: string; name: string; isDefault: boolean; intervals: Iv[] };
type Holiday = { id: string; name: string; kind: string; dateStart: string; dateEnd: string; departmentId: string | null; message: string | null };
const KIND: Record<string, string> = { holiday: 'Feriado', collective_vacation: 'Férias coletivas', recess: 'Recesso' };

export function BusinessHours() {
  const bh = useQuery({ queryKey: ['business-hours'], queryFn: () => get<BH[]>('/business-hours') });
  const [creating, setCreating] = useState(false);
  if (bh.isLoading) return <Loading />;
  if (bh.error) return <ErrorBox error={bh.error} />;
  return (
    <>
      {bh.data!.map((b) => <BHCard key={b.id} bh={b} />)}
      {creating ? <BHCard bh={null} onDone={() => setCreating(false)} /> : <div className="fv-acoes at-mb"><button className="fv-btn" onClick={() => setCreating(true)}><Icon name="mais" />Novo expediente</button></div>}
      <Holidays />
    </>
  );
}

function BHCard({ bh, onDone }: { bh: BH | null; onDone?: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [name, setName] = useState(bh?.name ?? 'Expediente');
  const [isDefault, setDefault] = useState(bh?.isDefault ?? false);
  const [iv, setIv] = useState<Iv[]>(bh?.intervals ?? []);
  useEffect(() => { if (bh) { setName(bh.name); setDefault(bh.isDefault); setIv(bh.intervals); } }, [bh]);
  const save = useMutation({
    mutationFn: () => (bh ? patch(`/business-hours/${bh.id}`, { name, isDefault, intervals: iv }) : post('/business-hours', { name, isDefault, intervals: iv })),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['business-hours'] }); toast('Expediente salvo.'); onDone?.(); },
    onError: (e) => toast(errorMessage(e), 'erro'),
  });
  return (
    <section className="fv-card">
      <div className="fv-card-titulo"><h2>{bh ? bh.name : 'Novo expediente'}</h2>{bh?.isDefault ? <span className="fv-tag fv-info">padrão</span> : null}</div>
      <div className="at-form-grade">
        <div className="fv-campo"><label htmlFor={`bh-${bh?.id ?? 'n'}`}>Nome</label><input id={`bh-${bh?.id ?? 'n'}`} value={name} onChange={(e) => setName(e.target.value)} /></div>
        <div className="fv-campo at-alinha-fim"><label className="fv-check"><input type="checkbox" checked={isDefault} onChange={(e) => setDefault(e.target.checked)} />Expediente padrão da organização</label></div>
      </div>
      <Intervals value={iv} onChange={setIv} />
      <p className="fv-ajuda">Horários no fuso da organização. Fora deles, o cliente recebe a mensagem “Fora do horário” e o SLA em horas úteis fica pausado.</p>
      <div className="fv-acoes">
        <button className={`fv-btn fv-prim${save.isPending ? ' fv-carregando' : ''}`} onClick={() => save.mutate()}>Salvar</button>
        {onDone ? <button className="fv-btn" onClick={onDone}>Cancelar</button> : null}
      </div>
    </section>
  );
}

function Holidays() {
  const qc = useQueryClient();
  const toast = useToast();
  const deps = useDepartments();
  const list = useQuery({ queryKey: ['holidays'], queryFn: () => get<Holiday[]>('/holidays') });
  const [open, setOpen] = useState(false);
  const [rm, setRm] = useState<Holiday | null>(null);
  const [f, setF] = useState({ name: '', kind: 'holiday', dateStart: '', dateEnd: '', departmentId: '', message: '' });
  const create = useMutation({
    mutationFn: () => post('/holidays', { ...f, dateEnd: f.dateEnd || f.dateStart, departmentId: f.departmentId || null, message: f.message || null }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['holidays'] }); setOpen(false); setF({ name: '', kind: 'holiday', dateStart: '', dateEnd: '', departmentId: '', message: '' }); toast('Data cadastrada.'); },
    onError: (e) => toast(errorMessage(e), 'erro'),
  });
  const remove = useMutation({ mutationFn: (id: string) => del(`/holidays/${id}`), onSuccess: () => { qc.invalidateQueries({ queryKey: ['holidays'] }); setRm(null); } });
  return (
    <section className="fv-card">
      <div className="fv-card-titulo"><h2>Feriados, recessos e férias coletivas</h2><button className="fv-btn fv-prim" onClick={() => setOpen(true)}><Icon name="mais" />Nova data</button></div>
      {list.isLoading ? <Loading /> : !list.data?.length ? <Empty icon="agenda" title="Nenhuma data cadastrada" /> : (
        <table className="fv-tabela">
          <thead><tr><th>Nome</th><th>Tipo</th><th>Período</th><th>Abrangência</th><th /></tr></thead>
          <tbody>{list.data.map((h) => (
            <tr key={h.id}>
              <td>{h.name}</td><td>{KIND[h.kind]}</td>
              <td>{fmtDate(h.dateStart.slice(0, 10) + 'T12:00:00Z')}{h.dateEnd !== h.dateStart ? ` a ${fmtDate(h.dateEnd.slice(0, 10) + 'T12:00:00Z')}` : ''}</td>
              <td>{h.departmentId ? deptName(deps.data, h.departmentId) : 'Toda a organização'}</td>
              <td className="at-tabela-acoes"><button className="fv-btn fv-discreto at-btn-ic" aria-label={`Excluir ${h.name}`} onClick={() => setRm(h)}><Icon name="x-lixeira" /></button></td>
            </tr>
          ))}</tbody>
        </table>
      )}
      <Dialog open={open} onClose={() => setOpen(false)} title="Nova data sem expediente" actions={<><button className="fv-btn" onClick={() => setOpen(false)}>Cancelar</button><button className={`fv-btn fv-prim${create.isPending ? ' fv-carregando' : ''}`} form="hol-form">Salvar</button></>}>
        <form id="hol-form" onSubmit={(e) => { e.preventDefault(); create.mutate(); }}>
          <div className="fv-campo"><label htmlFor="h-n">Nome</label><input id="h-n" required minLength={2} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
          <div className="at-form-grade">
            <div className="fv-campo"><label htmlFor="h-k">Tipo</label><select id="h-k" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>{Object.entries(KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
            <div className="fv-campo"><label htmlFor="h-d">Departamento</label><select id="h-d" value={f.departmentId} onChange={(e) => setF({ ...f, departmentId: e.target.value })}><option value="">Toda a organização</option>{deps.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></div>
            <div className="fv-campo"><label htmlFor="h-s">Início</label><input id="h-s" type="date" required value={f.dateStart} onChange={(e) => setF({ ...f, dateStart: e.target.value })} /></div>
            <div className="fv-campo"><label htmlFor="h-e">Fim</label><input id="h-e" type="date" min={f.dateStart} value={f.dateEnd} onChange={(e) => setF({ ...f, dateEnd: e.target.value })} /></div>
          </div>
          <div className="fv-campo"><label htmlFor="h-m">Mensagem específica (opcional)</label><textarea id="h-m" rows={3} value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} placeholder="Em branco: usa a mensagem automática de feriado" /></div>
        </form>
      </Dialog>
      <Confirm open={!!rm} onClose={() => setRm(null)} title="Excluir data" text={`Excluir “${rm?.name}”?`} danger busy={remove.isPending} onConfirm={() => rm && remove.mutate(rm.id)} confirmLabel="Excluir" />
    </section>
  );
}
