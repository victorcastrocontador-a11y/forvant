'use client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { del, errorMessage, post } from '@/lib/api';
import { useTags } from '@/lib/queries';
import type { Tag } from '@/lib/types';
import { Confirm } from '../Dialog';
import { Icon } from '../Icon';
import { useToast } from '../Toast';
import { Empty, Loading, TagChip } from '../ui';

const COLORS = ['#0E8A5C', '#0B76B8', '#B7791F', '#C2410C', '#B42318', '#7C3AED', '#475467'];

export function Tags() {
  const q = useTags();
  const qc = useQueryClient();
  const toast = useToast();
  const [name, setName] = useState('');
  const [color, setColor] = useState(COLORS[0]);
  const [rm, setRm] = useState<Tag | null>(null);
  const create = useMutation({ mutationFn: () => post('/tags', { name, color }), onSuccess: () => { qc.invalidateQueries({ queryKey: ['tags'] }); setName(''); }, onError: (e) => toast(errorMessage(e), 'erro') });
  const remove = useMutation({ mutationFn: (id: string) => del(`/tags/${id}`), onSuccess: () => { qc.invalidateQueries({ queryKey: ['tags'] }); setRm(null); } });
  return (
    <section className="fv-card">
      <h2>Etiquetas</h2>
      <form className="at-linha-form" onSubmit={(e) => { e.preventDefault(); create.mutate(); }}>
        <div className="fv-campo at-sem-margem"><label htmlFor="t-n">Nova etiqueta</label><input id="t-n" required maxLength={40} value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Urgente fiscal" /></div>
        <div className="at-cores" role="radiogroup" aria-label="Cor">
          {COLORS.map((c) => <button type="button" key={c} role="radio" aria-checked={color === c} aria-label={c} className="at-cor" style={{ background: c }} onClick={() => setColor(c)} />)}
        </div>
        <button className={`fv-btn fv-prim${create.isPending ? ' fv-carregando' : ''}`}><Icon name="mais" />Adicionar</button>
      </form>
      {q.isLoading ? <Loading /> : !q.data?.length ? <Empty icon="pasta" title="Nenhuma etiqueta" /> : (
        <div className="at-tags-grade">
          {q.data.map((t) => <span key={t.id} className="at-tag-item"><TagChip tag={t} /><button className="fv-btn fv-discreto at-btn-ic" aria-label={`Excluir ${t.name}`} onClick={() => setRm(t)}><Icon name="x-lixeira" /></button></span>)}
        </div>
      )}
      <Confirm open={!!rm} onClose={() => setRm(null)} title="Excluir etiqueta" text={`A etiqueta “${rm?.name}” será removida de todos os protocolos e clientes.`} danger confirmLabel="Excluir" busy={remove.isPending} onConfirm={() => rm && remove.mutate(rm.id)} />
    </section>
  );
}
