'use client';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useState } from 'react';
import { ChatPanel } from '@/components/central/ChatPanel';
import { NewTicketDialog } from '@/components/central/NewTicketDialog';
import { ListFilters, TicketList } from '@/components/central/TicketList';
import { Empty } from '@/components/ui';
import { useCan } from '@/lib/session';

function Central() {
  const router = useRouter();
  const sp = useSearchParams();
  const can = useCan();
  const selected = sp.get('t');
  const [filters, setFilters] = useState<ListFilters>({ view: sp.get('v') ?? 'mine', q: '', departmentId: '', priority: '' });
  const [creating, setCreating] = useState(false);

  const select = useCallback((id: string | null) => {
    const p = new URLSearchParams(sp.toString());
    if (id) p.set('t', id); else p.delete('t');
    router.replace(`/atendimentos${p.size ? `?${p}` : ''}`, { scroll: false });
  }, [router, sp]);

  return (
    <div className={`at-central${selected ? ' at-com-conversa' : ''}`}>
      <TicketList filters={filters} setFilters={(f) => { setFilters(f); if (f.view !== filters.view) { const p = new URLSearchParams(sp.toString()); p.set('v', f.view); router.replace(`/atendimentos?${p}`, { scroll: false }); } }} selectedId={selected} onSelect={select} onNew={() => setCreating(true)} canCreate={can('ticket.create')} />
      {selected ? (
        <ChatPanel key={selected} id={selected} onBack={() => select(null)} onOpenTicket={select} />
      ) : (
        <section className="at-col at-col-chat at-col-vazia">
          <Empty icon="x-mensagem" title="Selecione um atendimento">Escolha uma conversa na lista para ver o histórico, responder o cliente ou registrar anotações internas.</Empty>
        </section>
      )}
      {creating ? <NewTicketDialog onClose={() => setCreating(false)} onCreated={(id) => { setCreating(false); select(id); }} /> : null}
    </div>
  );
}

export default function AtendimentosPage() {
  return <Suspense><Central /></Suspense>;
}
