'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { errorMessage, get, put } from '@/lib/api';
import { useDepartments } from '@/lib/queries';
import { Icon } from '../Icon';
import { useToast } from '../Toast';
import { Empty, ErrorBox, Loading } from '../ui';

type Opt = { key: string; label: string; departmentId: string | null; human?: boolean };
type Flow = { enabled: boolean; maxAttempts: number; askCompany: boolean; options: Opt[] };
export type ChannelRow = { id: string; name: string; kind: string; displayPhone: string | null; status: string; isDefault: boolean };
export const useChannels = () => useQuery({ queryKey: ['channels'], queryFn: () => get<any[]>('/channels') });

export function BotFlow() {
  const ch = useChannels();
  const [id, setId] = useState('');
  useEffect(() => { if (!id && ch.data?.length) setId((ch.data.find((c) => c.isDefault) ?? ch.data[0]).id); }, [ch.data, id]);
  if (ch.isLoading) return <Loading />;
  if (ch.error) return <ErrorBox error={ch.error} />;
  if (!ch.data?.length) return <Empty icon="whatsapp" title="Nenhum número cadastrado">Cadastre um número em “WhatsApp e integrações”.</Empty>;
  return (
    <>
      {ch.data.length > 1 ? (
        <div className="fv-campo"><label htmlFor="bf-ch">Número</label><select id="bf-ch" value={id} onChange={(e) => setId(e.target.value)}>{ch.data.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
      ) : null}
      {id ? <FlowEditor key={id} channelId={id} /> : null}
    </>
  );
}

function FlowEditor({ channelId }: { channelId: string }) {
  const qc = useQueryClient();
  const toast = useToast();
  const deps = useDepartments();
  const q = useQuery({ queryKey: ['bot-flow', channelId], queryFn: () => get<Flow>(`/channels/${channelId}/bot-flow`) });
  const [f, setF] = useState<Flow | null>(null);
  useEffect(() => { if (q.data) setF(structuredClone(q.data)); }, [q.data]);
  const save = useMutation({ mutationFn: () => put(`/channels/${channelId}/bot-flow`, f), onSuccess: () => { qc.invalidateQueries({ queryKey: ['bot-flow', channelId] }); toast('Chatbot salvo.'); }, onError: (e) => toast(errorMessage(e), 'erro') });
  if (!f) return q.error ? <ErrorBox error={q.error} /> : <Loading />;
  const setOpt = (i: number, p: Partial<Opt>) => setF({ ...f, options: f.options.map((o, j) => (j === i ? { ...o, ...p } : o)) });
  const move = (i: number, d: number) => { const o = [...f.options]; const [x] = o.splice(i, 1); o.splice(i + d, 0, x); setF({ ...f, options: o }); };
  return (
    <form onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <section className="fv-card">
        <h2>Triagem automática</h2>
        <label className="fv-check"><input type="checkbox" checked={f.enabled} onChange={(e) => setF({ ...f, enabled: e.target.checked })} />Exibir menu de departamentos quando um novo protocolo for aberto</label>
        <label className="fv-check at-mt"><input type="checkbox" checked={f.askCompany} onChange={(e) => setF({ ...f, askCompany: e.target.checked })} />Perguntar a empresa quando o contato estiver vinculado a mais de uma</label>
        <div className="fv-campo at-mt"><label htmlFor="bf-a">Tentativas antes de encaminhar para atendimento humano</label><input id="bf-a" type="number" min={1} max={5} value={f.maxAttempts} onChange={(e) => setF({ ...f, maxAttempts: Number(e.target.value) })} /></div>
        <p className="fv-ajuda">O cabeçalho do menu e a mensagem de opção inválida são editados em “Mensagens automáticas”.</p>
      </section>
      <section className="fv-card">
        <div className="fv-card-titulo"><h2>Opções do menu</h2><button type="button" className="fv-btn" disabled={f.options.length >= 15} onClick={() => setF({ ...f, options: [...f.options, { key: String(f.options.length + 1), label: '', departmentId: null }] })}><Icon name="mais" />Opção</button></div>
        <table className="fv-tabela">
          <thead><tr><th>Nº</th><th>Texto</th><th>Destino</th><th>Humano</th><th /></tr></thead>
          <tbody>
            {f.options.map((o, i) => (
              <tr key={i}>
                <td><input className="at-num" aria-label="Número" required maxLength={3} value={o.key} onChange={(e) => setOpt(i, { key: e.target.value })} /></td>
                <td><input aria-label="Texto da opção" required maxLength={60} value={o.label} onChange={(e) => setOpt(i, { label: e.target.value })} /></td>
                <td><select aria-label="Departamento" value={o.departmentId ?? ''} onChange={(e) => setOpt(i, { departmentId: e.target.value || null })}><option value="">Departamento padrão</option>{deps.data?.filter((d) => d.active).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></td>
                <td><input type="checkbox" aria-label="Falar com atendente" checked={!!o.human} onChange={(e) => setOpt(i, { human: e.target.checked })} /></td>
                <td className="at-tabela-acoes">
                  <button type="button" className="fv-btn fv-discreto at-btn-ic" aria-label="Subir" disabled={i === 0} onClick={() => move(i, -1)}><Icon name="seta" className="fv-ic at-gira-cima" /></button>
                  <button type="button" className="fv-btn fv-discreto at-btn-ic" aria-label="Remover" onClick={() => setF({ ...f, options: f.options.filter((_, j) => j !== i) })}><Icon name="x-lixeira" /></button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="fv-ajuda">Marque “Humano” na opção “Falar com um atendente”: ela é obrigatória e encaminha sem triagem adicional.</p>
        <div className="at-previa-msg at-mt">{f.options.map((o) => `${o.key} — ${o.label}`).join('\n')}</div>
      </section>
      <div className="fv-acoes"><button className={`fv-btn fv-prim${save.isPending ? ' fv-carregando' : ''}`}><Icon name="ok" />Salvar</button></div>
    </form>
  );
}
