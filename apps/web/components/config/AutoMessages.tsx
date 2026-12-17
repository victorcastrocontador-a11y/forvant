'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { del, errorMessage, get, post, put } from '@/lib/api';
import { Icon } from '../Icon';
import { useToast } from '../Toast';
import { ErrorBox, Loading } from '../ui';
import { RichText } from '../central/Timeline';

type Item = { key: string; label: string; body: string; active: boolean; default: string; customized: boolean };

export function AutoMessages() {
  const q = useQuery({ queryKey: ['auto-messages'], queryFn: () => get<{ variables: string[]; items: Item[] }>('/auto-messages') });
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} />;
  return (
    <>
      <div className="fv-msg fv-info"><Icon name="info" /><span>Use as variáveis entre chaves duplas. Formatação do WhatsApp: <code>*negrito*</code>, <code>_itálico_</code>, <code>~riscado~</code>.</span></div>
      {q.data!.items.map((it) => <AutoItem key={it.key} item={it} variables={q.data!.variables} />)}
    </>
  );
}

function AutoItem({ item, variables }: { item: Item; variables: string[] }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [body, setBody] = useState(item.body);
  const [active, setActive] = useState(item.active);
  const [preview, setPreview] = useState<{ text: string; missing: string[] } | null>(null);
  const ta = useRef<HTMLTextAreaElement>(null);
  const dirty = body !== item.body || active !== item.active;
  const save = useMutation({ mutationFn: () => put(`/auto-messages/${item.key}`, { body, active }), onSuccess: () => { qc.invalidateQueries({ queryKey: ['auto-messages'] }); toast(`“${item.label}” salva.`); }, onError: (e) => toast(errorMessage(e), 'erro') });
  const reset = useMutation({ mutationFn: () => del(`/auto-messages/${item.key}`), onSuccess: () => { setBody(item.default); setActive(true); qc.invalidateQueries({ queryKey: ['auto-messages'] }); toast('Texto padrão restaurado.'); } });
  function insert(v: string) {
    const el = ta.current;
    const pos = el?.selectionStart ?? body.length;
    setBody(body.slice(0, pos) + v + body.slice(el?.selectionEnd ?? pos));
    setTimeout(() => { el?.focus(); el?.setSelectionRange(pos + v.length, pos + v.length); }, 0);
  }
  return (
    <section className="fv-card">
      <div className="fv-card-titulo">
        <h2>{item.label}</h2>
        <div className="fv-acoes">
          {item.customized ? <span className="fv-tag fv-info">personalizada</span> : null}
          <label className="fv-check"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />Ativa</label>
        </div>
      </div>
      <div className="fv-campo">
        <textarea ref={ta} rows={Math.min(10, body.split('\n').length + 1)} value={body} onChange={(e) => { setBody(e.target.value); setPreview(null); }} maxLength={4096} aria-label={`Texto: ${item.label}`} />
        <div className="at-var-lista">{variables.map((v) => <button type="button" key={v} onClick={() => insert(v)}>{v}</button>)}</div>
      </div>
      {preview ? (
        <div className="at-mb">
          <div className="at-previa-msg"><RichText text={preview.text} /></div>
          {preview.missing.length ? <p className="fv-mudo">Sem dados de exemplo para: {preview.missing.join(', ')}</p> : null}
        </div>
      ) : null}
      <div className="fv-acoes">
        <button type="button" className={`fv-btn fv-prim${save.isPending ? ' fv-carregando' : ''}`} disabled={!dirty} onClick={() => save.mutate()}>Salvar</button>
        <button type="button" className="fv-btn" onClick={async () => setPreview(await post('/auto-messages/preview', { body }))}>Pré-visualizar</button>
        {item.customized ? <button type="button" className="fv-btn fv-discreto" onClick={() => reset.mutate()}>Restaurar padrão</button> : null}
      </div>
    </section>
  );
}
