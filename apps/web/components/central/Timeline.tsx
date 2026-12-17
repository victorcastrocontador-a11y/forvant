'use client';
import { Fragment, useEffect, useLayoutEffect, useRef } from 'react';
import { fmtDayHeader, fmtTime, localDay, waSegments } from '@/lib/format';
import type { TimelineItem } from '@/lib/types';
import { Icon } from '../Icon';
import { AttachmentView } from './Attachment';

const NOTE_KIND: Record<string, string> = { note: 'Anotação interna', help_request: 'Pedido de ajuda', technical_guidance: 'Orientação técnica' };
const STATUS_ICON: Record<string, { icon: string; label: string; cls?: string }> = {
  queued: { icon: 'relogio', label: 'Na fila de envio' },
  sent: { icon: 'x-check', label: 'Enviada' },
  delivered: { icon: 'x-check-duplo', label: 'Entregue' },
  read: { icon: 'x-check-duplo', label: 'Lida', cls: 'at-lida' },
  failed: { icon: 'erro', label: 'Falha no envio', cls: 'at-falha' },
};

export function RichText({ text }: { text: string }) {
  return (
    <>
      {waSegments(text).map((s, i) =>
        s.url ? <a key={i} href={s.url} target="_blank" rel="noopener noreferrer nofollow">{s.t}</a>
        : s.b ? <strong key={i}>{s.t}</strong>
        : s.i ? <em key={i}>{s.t}</em>
        : s.s ? <s key={i}>{s.t}</s>
        : <Fragment key={i}>{s.t}</Fragment>,
      )}
    </>
  );
}

export function Timeline({ items, onReply, onRetry, showProtocol, focusId }: {
  items: TimelineItem[]; onReply?: (m: Extract<TimelineItem, { entry: 'message' }>) => void; onRetry?: (id: string) => void; showProtocol?: boolean; focusId?: string | null;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const lastId = items[items.length - 1]?.id;

  useLayoutEffect(() => {
    const el = ref.current;
    if (el && atBottom.current) el.scrollTop = el.scrollHeight;
  }, [lastId, items.length]);
  useEffect(() => {
    atBottom.current = true;
    const el = ref.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [focusId]);

  let lastDay = '';
  return (
    <div className="at-timeline" ref={ref} onScroll={(e) => { const el = e.currentTarget; atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; }} role="log" aria-label="Histórico da conversa" aria-live="polite">
      {items.map((it) => {
        const day = localDay(it.createdAt);
        const header = day !== lastDay ? <div className="at-dia" key={`d-${day}`}><span>{fmtDayHeader(it.createdAt)}</span></div> : null;
        lastDay = day;

        if (it.entry === 'note')
          return (
            <Fragment key={it.id}>
              {header}
              <div className={`at-nota at-nota-${it.kind}`}>
                <div className="at-nota-cab"><Icon name="x-cadeado" /><strong>{NOTE_KIND[it.kind] ?? 'Anotação'}</strong><span>· {it.authorName ?? 'Equipe'} · não é enviada ao cliente</span><time>{fmtTime(it.createdAt)}</time></div>
                <div className="at-texto"><RichText text={it.body} /></div>
                {it.attachments.length ? <div className="at-anexos">{it.attachments.map((a) => <AttachmentView key={a.id} a={a} />)}</div> : null}
              </div>
            </Fragment>
          );

        const m = it;
        if (m.authorType === 'system' || m.direction === 'system')
          return (
            <Fragment key={m.id}>
              {header}
              <div className="at-evento"><span>{m.body}</span><time>{fmtTime(m.createdAt)}</time></div>
            </Fragment>
          );

        const out = m.direction === 'outbound';
        const st = out ? STATUS_ICON[m.status] : null;
        const author = out ? (m.authorType === 'user' ? `${m.authorName ?? 'Atendente'}${m.authorDepartment ? ` · ${m.authorDepartment}` : ''}` : m.authorName ?? 'Automação') : null;
        return (
          <Fragment key={m.id}>
            {header}
            <div className={`at-msg ${out ? 'at-msg-saida' : 'at-msg-entrada'} at-msg-${m.authorType}`} id={`m-${m.id}`}>
              <div className="at-balao">
                {author ? <div className="at-msg-autor">{author}{m.isIntervention ? <span className="fv-tag fv-info at-tag-mini">intervenção</span> : null}</div> : null}
                {showProtocol && m.ticket ? <div className="at-msg-protocolo">{m.ticket.protocol}</div> : null}
                {m.replyTo ? (
                  <a className="at-citacao" href={`#m-${m.replyTo.id}`}>
                    <strong>{m.replyTo.direction === 'inbound' ? m.replyTo.authorName ?? 'Cliente' : 'Equipe'}</strong>
                    <span>{m.replyTo.body ?? (m.replyTo.type !== 'text' ? `[${m.replyTo.type}]` : '')}</span>
                  </a>
                ) : null}
                {m.templateName ? <div className="at-msg-modelo"><Icon name="documentos" />Modelo: {m.templateName}</div> : null}
                {m.attachments.length ? <div className="at-anexos">{m.attachments.map((a) => <AttachmentView key={a.id} a={a} />)}</div> : null}
                {m.body ? <div className="at-texto"><RichText text={m.body} /></div> : !m.attachments.length ? <div className="at-texto fv-mudo">[{m.type}]</div> : null}
                <div className="at-msg-rodape">
                  <time dateTime={m.createdAt}>{fmtTime(m.createdAt)}</time>
                  {st ? <span className={`at-entrega ${st.cls ?? ''}`} title={st.label}><Icon name={st.icon} /><span className="fv-sr">{st.label}</span></span> : null}
                </div>
                {m.status === 'failed' ? (
                  <div className="at-msg-erro">
                    <span>{m.error ?? 'Não foi possível enviar.'}</span>
                    {onRetry ? <button type="button" className="fv-btn fv-peq" onClick={() => onRetry(m.id)}><Icon name="recalc" />Reenviar</button> : null}
                  </div>
                ) : null}
              </div>
              {onReply ? <button type="button" className="at-msg-acao" onClick={() => onReply(m)} aria-label="Responder a esta mensagem" title="Responder"><Icon name="x-responder" /></button> : null}
            </div>
          </Fragment>
        );
      })}
    </div>
  );
}
