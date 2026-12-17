'use client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api, errorMessage, post } from '@/lib/api';
import { fmtBytes } from '@/lib/format';
import { useQuickReplies, useUsers } from '@/lib/queries';
import type { Attachment, TicketDetail, TimelineItem } from '@/lib/types';
import { Icon } from '../Icon';
import { useToast } from '../Toast';

type Msg = Extract<TimelineItem, { entry: 'message' }>;
type Draft = { text: string; mode: 'reply' | 'note' };
const drafts = new Map<string, Draft>();
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

export function Composer({ ticket, replyTo, clearReply, onTemplate }: { ticket: TicketDetail; replyTo: Msg | null; clearReply: () => void; onTemplate: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const quick = useQuickReplies();
  const users = useUsers();
  const canReply = ticket.permissions.reply;
  const closed = ['closed', 'cancelled'].includes(ticket.status);

  const [mode, setMode] = useState<'reply' | 'note'>(drafts.get(ticket.id)?.mode ?? (canReply ? 'reply' : 'note'));
  const [text, setText] = useState(drafts.get(ticket.id)?.text ?? '');
  const [files, setFiles] = useState<(Attachment & { uploading?: boolean; localId: string })[]>([]);
  const [noteKind, setNoteKind] = useState('note');
  const [mentions, setMentions] = useState<{ id: string; name: string }[]>([]);
  const [popup, setPopup] = useState<{ kind: 'quick' | 'mention'; query: string; index: number } | null>(null);
  const cmid = useRef(uid());
  const ta = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const d = drafts.get(ticket.id);
    setText(d?.text ?? '');
    setMode(d?.mode ?? (canReply && !closed ? 'reply' : 'note'));
    setFiles([]);
    setMentions([]);
    cmid.current = uid();
  }, [ticket.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { drafts.set(ticket.id, { text, mode }); }, [ticket.id, text, mode]);
  useEffect(() => { if (replyTo) { setMode('reply'); ta.current?.focus(); } }, [replyTo]);
  useEffect(() => {
    const el = ta.current;
    if (el) { el.style.height = 'auto'; el.style.height = `${Math.min(el.scrollHeight, 220)}px`; }
  }, [text]);

  const options = useMemo(() => {
    if (!popup) return [];
    const q = popup.query.toLowerCase();
    if (popup.kind === 'quick') {
      return (quick.data ?? []).filter((r) => !r.departmentId || r.departmentId === ticket.currentDepartmentId)
        .filter((r) => r.shortcut.includes(q) || r.title.toLowerCase().includes(q)).slice(0, 8)
        .map((r) => ({ id: r.id, label: `/${r.shortcut}`, sub: r.title }));
    }
    return (users.data ?? []).filter((u) => u.active && u.displayName.toLowerCase().includes(q)).slice(0, 8).map((u) => ({ id: u.id, label: u.displayName, sub: u.jobTitle ?? '' }));
  }, [popup, quick.data, users.data, ticket.currentDepartmentId]);

  function onChange(v: string) {
    setText(v);
    const el = ta.current;
    const pos = el?.selectionStart ?? v.length;
    const before = v.slice(0, pos);
    const q = /(?:^|\n)\/([\w-]*)$/.exec(before);
    if (q) return setPopup({ kind: 'quick', query: q[1], index: 0 });
    const m = mode === 'note' ? /(?:^|\s)@([\p{L}\w]*)$/u.exec(before) : null;
    if (m) return setPopup({ kind: 'mention', query: m[1], index: 0 });
    setPopup(null);
  }

  async function pick(id: string) {
    const el = ta.current;
    const pos = el?.selectionStart ?? text.length;
    const before = text.slice(0, pos);
    const after = text.slice(pos);
    if (popup?.kind === 'quick') {
      try {
        const r = await post<{ text: string; missing: string[] }>(`/quick-replies/${id}/render?ticketId=${ticket.id}`);
        const start = before.replace(/\/[\w-]*$/, '');
        setText(start + r.text + after);
        if (r.missing.length) toast(`Sem dados para: ${r.missing.join(', ')}. Revise o texto antes de enviar.`, 'alerta');
      } catch (e) {
        toast(errorMessage(e), 'erro');
      }
    } else if (popup?.kind === 'mention') {
      const u = users.data?.find((x) => x.id === id);
      if (u) {
        const start = before.replace(/@[\p{L}\w]*$/u, '');
        setText(`${start}@${u.displayName} ${after}`);
        setMentions((ms) => (ms.some((x) => x.id === id) ? ms : [...ms, { id, name: u.displayName }]));
      }
    }
    setPopup(null);
    setTimeout(() => ta.current?.focus(), 0);
  }

  async function addFiles(list: FileList | null) {
    if (!list) return;
    for (const f of Array.from(list)) {
      const localId = uid();
      setFiles((x) => [...x, { id: '', fileName: f.name, mimeType: f.type, sizeBytes: f.size, status: 'pending', uploading: true, localId }]);
      const fd = new FormData();
      fd.append('file', f);
      try {
        const r = await api<Attachment>(`/attachments`, { method: 'POST', form: fd, query: { ticketId: ticket.id } });
        setFiles((x) => x.map((a) => (a.localId === localId ? { ...r, status: 'ready', localId } : a)));
      } catch (e) {
        setFiles((x) => x.filter((a) => a.localId !== localId));
        toast(`${f.name}: ${errorMessage(e)}`, 'erro');
      }
    }
  }

  const send = useMutation({
    mutationFn: async () => {
      const attachmentIds = files.filter((f) => f.id).map((f) => f.id);
      if (mode === 'note') {
        const ids = mentions.filter((m) => text.includes(`@${m.name}`)).map((m) => m.id);
        return post(`/tickets/${ticket.id}/notes`, { body: text, kind: noteKind, mentions: ids, attachmentIds });
      }
      return post(`/tickets/${ticket.id}/messages`, { clientMessageId: cmid.current, body: text || null, attachmentIds, replyToId: replyTo?.id ?? null });
    },
    onSuccess: () => {
      setText('');
      setFiles([]);
      setMentions([]);
      drafts.delete(ticket.id);
      clearReply();
      cmid.current = uid();
      qc.invalidateQueries({ queryKey: ['timeline', ticket.id] });
      qc.invalidateQueries({ queryKey: ['ticket', ticket.id] });
      qc.invalidateQueries({ queryKey: ['tickets'] });
    },
    onError: (e) => toast(errorMessage(e), 'erro'),
  });

  const uploading = files.some((f) => f.uploading);
  const empty = !text.trim() && !files.some((f) => f.id);
  const replyBlocked = mode === 'reply' && (!canReply || closed || !ticket.windowOpen);
  const disabled = send.isPending || uploading || empty || replyBlocked;

  function onKey(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (popup && options.length) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setPopup({ ...popup, index: (popup.index + 1) % options.length }); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); setPopup({ ...popup, index: (popup.index - 1 + options.length) % options.length }); return; }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pick(options[popup.index].id); return; }
      if (e.key === 'Escape') { e.preventDefault(); setPopup(null); return; }
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      if (!disabled) send.mutate();
    }
  }

  return (
    <div className={`at-composer${mode === 'note' ? ' at-composer-nota' : ''}`}>
      <div className="at-composer-abas" role="tablist" aria-label="Tipo de mensagem">
        <button role="tab" aria-selected={mode === 'reply'} className={mode === 'reply' ? 'at-ativo' : ''} onClick={() => setMode('reply')} disabled={!canReply || closed}>
          <Icon name="whatsapp" />Responder ao cliente
        </button>
        <button role="tab" aria-selected={mode === 'note'} className={mode === 'note' ? 'at-ativo' : ''} onClick={() => { setMode('note'); clearReply(); }}>
          <Icon name="x-cadeado" />Anotação interna
        </button>
        {mode === 'note' ? (
          <select className="at-nota-tipo" value={noteKind} onChange={(e) => setNoteKind(e.target.value)} aria-label="Tipo de anotação">
            <option value="note">Anotação</option>
            <option value="help_request">Pedido de ajuda (avisa supervisores)</option>
            <option value="technical_guidance">Orientação técnica</option>
          </select>
        ) : null}
      </div>

      {mode === 'reply' && !closed && canReply && !ticket.windowOpen ? (
        <div className="fv-msg fv-alerta at-composer-aviso">
          <Icon name="relogio" />
          <span>A janela de 24 horas do WhatsApp está fechada: o cliente não escreve há mais de 24 h. Envie um <strong>modelo aprovado</strong> para retomar a conversa.</span>
          <button className="fv-btn fv-peq" onClick={onTemplate}>Enviar modelo</button>
        </div>
      ) : null}
      {mode === 'reply' && closed ? <div className="fv-msg at-composer-aviso"><Icon name="info" /><span>Protocolo encerrado. Reabra-o ou aguarde o cliente iniciar um novo atendimento.</span></div> : null}
      {mode === 'note' ? <div className="at-composer-dica"><Icon name="x-cadeado" />Visível apenas para a equipe. Use @ para mencionar um colega.</div> : null}

      {replyTo ? (
        <div className="at-citacao at-citacao-composer">
          <span><strong>Respondendo a {replyTo.direction === 'inbound' ? replyTo.authorName ?? 'cliente' : 'mensagem da equipe'}</strong><span>{replyTo.body ?? `[${replyTo.type}]`}</span></span>
          <button className="fv-btn fv-discreto fv-peq" onClick={clearReply} aria-label="Cancelar resposta"><Icon name="fechar" /></button>
        </div>
      ) : null}

      {files.length ? (
        <ul className="at-composer-anexos">
          {files.map((f) => (
            <li key={f.localId} className={f.uploading ? 'at-enviando' : ''}>
              <Icon name="arquivo" /><span>{f.fileName}<small>{f.uploading ? 'enviando…' : fmtBytes(f.sizeBytes)}</small></span>
              {!f.uploading ? <button onClick={() => setFiles((x) => x.filter((a) => a.localId !== f.localId))} aria-label={`Remover ${f.fileName}`}><Icon name="fechar" /></button> : null}
            </li>
          ))}
        </ul>
      ) : null}

      <div className="at-composer-linha" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); addFiles(e.dataTransfer.files); }}>
        <button className="fv-btn fv-discreto at-btn-ic" onClick={() => fileInput.current?.click()} aria-label="Anexar arquivo" title="Anexar arquivo" disabled={mode === 'reply' && replyBlocked}>
          <Icon name="x-clipe" />
        </button>
        <input ref={fileInput} type="file" multiple hidden onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />
        <div className="at-composer-campo">
          {popup && options.length ? (
            <ul className="at-sugestoes" role="listbox" aria-label={popup.kind === 'quick' ? 'Respostas rápidas' : 'Mencionar'}>
              {options.map((o, i) => (
                <li key={o.id} role="option" aria-selected={i === popup.index}>
                  <button type="button" onMouseDown={(e) => { e.preventDefault(); pick(o.id); }}><strong>{o.label}</strong><span>{o.sub}</span></button>
                </li>
              ))}
            </ul>
          ) : null}
          <textarea
            ref={ta}
            rows={1}
            value={text}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={onKey}
            onPaste={(e) => { if (e.clipboardData.files.length) { e.preventDefault(); addFiles(e.clipboardData.files); } }}
            placeholder={mode === 'note' ? 'Escreva uma anotação para a equipe…' : replyBlocked ? '' : 'Mensagem para o cliente — digite / para respostas rápidas'}
            disabled={mode === 'reply' && replyBlocked}
            aria-label={mode === 'note' ? 'Anotação interna' : 'Mensagem para o cliente'}
            maxLength={mode === 'note' ? 10000 : 4096}
          />
        </div>
        <button className={`fv-btn fv-prim at-enviar${send.isPending ? ' fv-carregando' : ''}`} onClick={() => send.mutate()} disabled={disabled} aria-label={mode === 'note' ? 'Salvar anotação' : 'Enviar mensagem'}>
          <Icon name="enviar" /><span className="at-enviar-rot">{mode === 'note' ? 'Anotar' : 'Enviar'}</span>
        </button>
      </div>
    </div>
  );
}
