'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { ApiError, errorMessage, get, post } from '@/lib/api';
import type { TicketDetail, TimelineItem } from '@/lib/types';
import { Icon } from '../Icon';
import { useToast } from '../Toast';
import { Empty, ErrorBox, Loading } from '../ui';
import { Composer } from './Composer';
import { InfoPanel } from './InfoPanel';
import { TicketHeader } from './TicketHeader';
import { Timeline } from './Timeline';

type Msg = Extract<TimelineItem, { entry: 'message' }>;

export function ChatPanel({ id, onBack, onOpenTicket }: { id: string; onBack: () => void; onOpenTicket: (id: string) => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [replyTo, setReplyTo] = useState<Msg | null>(null);
  const [infoOpen, setInfoOpen] = useState(true);
  const [allHistory, setAllHistory] = useState(false);
  const [templateOpen, setTemplateOpen] = useState(false);

  const ticket = useQuery({ queryKey: ['ticket', id], queryFn: () => get<TicketDetail>(`/tickets/${id}`) });
  const timeline = useQuery({ queryKey: ['timeline', id, allHistory], queryFn: () => get<{ items: TimelineItem[]; hasMore: boolean }>(`/tickets/${id}/timeline`, { all: allHistory ? 1 : undefined }) });

  useEffect(() => { setReplyTo(null); setAllHistory(false); }, [id]);
  useEffect(() => {
    if (window.matchMedia('(max-width: 1280px)').matches) setInfoOpen(false);
  }, []);
  const unread = ticket.data?.unreadCount ?? 0;
  useEffect(() => {
    if (unread > 0 && document.visibilityState === 'visible') {
      post(`/tickets/${id}/read`).then(() => { qc.invalidateQueries({ queryKey: ['counters'] }); qc.invalidateQueries({ queryKey: ['tickets'] }); }).catch(() => {});
    }
  }, [id, unread, qc]);

  if (ticket.isLoading) return <section className="at-col at-col-chat"><Loading /></section>;
  if (ticket.error)
    return (
      <section className="at-col at-col-chat">
        {ticket.error instanceof ApiError && ticket.error.status === 404 ? <Empty icon="x-cadeado" title="Atendimento indisponível">O protocolo não existe ou você não tem acesso a ele.</Empty> : <ErrorBox error={ticket.error} onRetry={() => ticket.refetch()} />}
      </section>
    );
  const t = ticket.data!;

  async function retry(messageId: string) {
    try {
      await post(`/messages/${messageId}/retry`);
      qc.invalidateQueries({ queryKey: ['timeline', id] });
      toast('Reenvio solicitado.');
    } catch (e) {
      toast(errorMessage(e), 'erro');
    }
  }

  return (
    <>
      <section className="at-col at-col-chat" aria-label={`Conversa com ${t.contact.name}`}>
        <TicketHeader t={t} onBack={onBack} onToggleInfo={() => setInfoOpen(!infoOpen)} infoOpen={infoOpen} templateOpen={templateOpen} setTemplateOpen={setTemplateOpen} />
        {!t.permissions.reply && !['closed', 'cancelled', 'resolved'].includes(t.status) ? (
          <div className="at-faixa-aviso">
            <Icon name="info" />
            {t.assignee ? <span>Atendimento de <strong>{t.assignee.displayName}</strong>. Você pode acompanhar e registrar anotações internas.</span> : <span>Atendimento na fila do departamento. Assuma para responder o cliente.</span>}
          </div>
        ) : null}
        {t.protocolHistory.length > 1 ? (
          <div className="at-historico-alternar">
            <label className="fv-check"><input type="checkbox" checked={allHistory} onChange={(e) => setAllHistory(e.target.checked)} />Mostrar conversas de protocolos anteriores</label>
          </div>
        ) : null}
        {timeline.isLoading ? <Loading /> : timeline.error ? <ErrorBox error={timeline.error} onRetry={() => timeline.refetch()} /> : (
          <Timeline items={timeline.data!.items} onReply={t.permissions.reply ? setReplyTo : undefined} onRetry={t.permissions.reply ? retry : undefined} showProtocol={allHistory} focusId={id} />
        )}
        <Composer ticket={t} replyTo={replyTo} clearReply={() => setReplyTo(null)} onTemplate={() => setTemplateOpen(true)} />
      </section>
      {infoOpen ? <InfoPanel t={t} onOpenTicket={onOpenTicket} onClose={() => setInfoOpen(false)} /> : null}
    </>
  );
}
