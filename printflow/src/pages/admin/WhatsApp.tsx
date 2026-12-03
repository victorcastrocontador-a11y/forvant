import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowLeft, CheckCheck, Factory, FileText, MessageCircle, Paperclip, Phone, Search, Send, ShoppingBag, Smile, Wand2, Zap, Activity } from 'lucide-react';
import type { ConversationStatus } from '../../types';
import { effectiveStatus, OFFSET_PERM, useCurrentUser, useStore } from '../../store/StoreContext';
import { Avatar, Button, EmptyState, IconButton, Tabs } from '../../components/ui';
import { StatusBadge } from '../../components/StatusBadge';
import { QuoteBuilder } from '../../components/admin/QuoteBuilder';
import { OrderDrawer } from '../../components/admin/OrderDrawer';
import { OffsetQuoteModal } from '../../components/admin/OffsetQuoteModal';
import { OffsetQuotePanel } from '../../components/admin/OffsetQuotePanel';
import { useToast } from '../../components/Toast';
import { cls, fmtDate, fmtTime, money, paymentLabel } from '../../lib/format';

/**
 * Atendimento WhatsApp simulado.
 * TODO(API do WhatsApp): integrar WhatsApp Business Cloud API (Meta) — webhooks para receber mensagens,
 * endpoint /messages para enviar, templates aprovados para iniciar conversas e mídia via upload.
 */

const autoReplies = ['Perfeito, obrigado! 🙌', 'Show! Vou ver aqui e já te retorno.', 'Combinado 👍', 'Ótimo, pode seguir então!'];

export default function WhatsApp() {
  const { db, api } = useStore();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [filter, setFilter] = useState<'todas' | 'naolidas' | 'pedido'>('todas');
  const [q, setQ] = useState('');
  const [text, setText] = useState('');
  const [quick, setQuick] = useState(false);
  const [builder, setBuilder] = useState<null | 'quote' | 'order'>(null);
  const [drawer, setDrawer] = useState<string | null>(null);
  const [typing, setTyping] = useState(false);
  const [offsetNew, setOffsetNew] = useState(false);
  const [offsetOpen, setOffsetOpen] = useState<string | null>(null);
  const user = useCurrentUser();
  const selectedId = params.get('c');
  const conv = db.conversations.find((c) => c.id === selectedId);
  const endRef = useRef<HTMLDivElement>(null);

  const list = useMemo(() => {
    const t = q.toLowerCase();
    return [...db.conversations]
      .filter((c) => filter === 'todas' || (filter === 'naolidas' ? c.unread > 0 : !!c.orderId))
      .filter((c) => !t || c.name.toLowerCase().includes(t) || c.phone.includes(t) || c.topic.toLowerCase().includes(t))
      .sort((a, b) => (b.messages.at(-1)?.at ?? '').localeCompare(a.messages.at(-1)?.at ?? ''));
  }, [db.conversations, filter, q]);

  useEffect(() => {
    if (conv?.unread) api.markRead(conv.id);
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [conv?.id, conv?.messages.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const select = (id: string | null) => setParams(id ? { c: id } : {}, { replace: true });
  const order = conv?.orderId ? db.orders.find((o) => o.id === conv.orderId) : undefined;
  const customer = conv?.customerId ? db.customers.find((c) => c.id === conv.customerId) : undefined;
  const history = customer ? db.orders.filter((o) => o.customerId === customer.id) : [];
  const offsetQuotes = conv ? db.offsetQuotes.filter((q) => q.conversationId === conv.id) : [];

  const simulateReply = (convId: string) => {
    setTyping(true);
    setTimeout(() => {
      api.sendMessage(convId, autoReplies[Math.floor(Math.random() * autoReplies.length)], undefined, 'cliente');
      setTyping(false);
    }, 1800);
  };

  const send = (msg = text) => {
    if (!conv || !msg.trim()) return;
    api.sendMessage(conv.id, msg.trim());
    setText('');
    setQuick(false);
    simulateReply(conv.id);
  };

  const transform = () => {
    if (!conv) return;
    if (order && (order.commercialStatus === 'Orçamento' || order.commercialStatus === 'Aguardando aprovação')) {
      api.convertQuote(order.id);
      api.sendMessage(conv.id, `✅ Pedido #${order.number} confirmado! Valor: ${money(order.total)}. Chave Pix: ${db.settings.pixKey}`);
      api.sendMessage(conv.id, `Orçamento #${order.number} transformado em pedido · conta a receber gerada`, undefined, 'sistema');
      toast.success(`Pedido #${order.number} criado`, 'Conta a receber gerada e vinculada à conversa.');
      return;
    }
    setBuilder('order');
  };

  const unreadTotal = db.conversations.reduce((a, c) => a + c.unread, 0);

  return (
    <div className="-mx-4 -mt-6 sm:-mx-6 lg:mx-0 lg:mt-0">
      <div className="hidden lg:mb-4 lg:block">
        <h1 className="text-2xl font-extrabold tracking-tight">Atendimento via WhatsApp</h1>
        <p className="text-sm text-ink-soft">Converse com clientes, envie orçamentos e converta em pedidos. <span className="font-semibold text-emerald-600">(integração simulada)</span></p>
      </div>
      <div className="grid h-[calc(100vh-64px-64px)] grid-cols-1 overflow-hidden bg-white lg:h-[calc(100vh-190px)] lg:grid-cols-[320px_minmax(0,1fr)] lg:rounded-2xl lg:border lg:border-slate-100 lg:shadow-soft xl:grid-cols-[320px_1fr_300px]">
        {/* Lista */}
        <section className={cls('flex min-h-0 min-w-0 flex-col border-r border-slate-100', conv && 'hidden lg:flex')}>
          <div className="space-y-3 border-b border-slate-100 p-4">
            <div className="flex items-center justify-between">
              <p className="font-bold">Conversas</p>
              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">● {db.conversations.length} ativas</span>
            </div>
            <label className="relative block">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar conversa…" className="h-9 w-full rounded-xl bg-slate-100 pl-9 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/30" />
            </label>
            <Tabs value={filter} onChange={setFilter} tabs={[{ id: 'todas', label: 'Todas' }, { id: 'naolidas', label: 'Não lidas', count: unreadTotal }, { id: 'pedido', label: 'Com pedido' }]} />
          </div>
          <ul className="scrollbar-thin flex-1 overflow-y-auto">
            {list.map((c) => {
              const last = c.messages.at(-1);
              const o = c.orderId ? db.orders.find((x) => x.id === c.orderId) : undefined;
              return (
                <li key={c.id}>
                  <button onClick={() => select(c.id)} className={cls('flex w-full gap-3 border-b border-slate-50 px-4 py-3 text-left transition', c.id === selectedId ? 'bg-emerald-50/70' : 'hover:bg-slate-50')}>
                    <Avatar name={c.name} color={c.avatarColor} className="h-11 w-11 text-sm" />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-2">
                        <span className="truncate text-sm font-bold">{c.name}</span>
                        <span className="shrink-0 text-[10px] text-ink-muted">{last ? fmtTime(last.at) : ''}</span>
                      </span>
                      <span className="block truncate text-xs text-ink-soft">{last?.from === 'atendente' && '✓ '}{last?.text}</span>
                      <span className="mt-1 flex items-center gap-1.5">
                        <span className="rounded bg-slate-100 px-1.5 text-[10px] font-medium text-ink-soft">{c.topic}</span>
                        <span className={cls('rounded px-1.5 text-[10px] font-semibold', c.status === 'Resolvida' ? 'bg-slate-100 text-ink-muted' : c.status === 'Aguardando cliente' ? 'bg-amber-50 text-amber-700' : 'bg-emerald-50 text-emerald-700')}>{c.status}</span>
                        {o && <StatusBadge status={o.commercialStatus} className="!py-0 !text-[10px]" />}
                        {c.unread > 0 && <span className="ml-auto flex h-5 min-w-5 items-center justify-center rounded-full bg-emerald-500 px-1.5 text-[10px] font-bold text-white">{c.unread}</span>}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
            {!list.length && <EmptyState icon={MessageCircle} title="Nenhuma conversa" description="Nada encontrado com esse filtro." />}
          </ul>
        </section>

        {/* Chat */}
        <section className={cls('flex min-h-0 min-w-0 flex-col bg-[#F4F1EC]', !conv && 'hidden lg:flex')}>
          {conv ? (
            <>
              <header className="flex items-center gap-3 border-b border-slate-200 bg-white px-4 py-3">
                <IconButton icon={ArrowLeft} label="Voltar" className="lg:hidden" onClick={() => select(null)} />
                <Avatar name={conv.name} color={conv.avatarColor} />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-bold">{conv.name}</p>
                  <p className="text-xs text-emerald-600">{typing ? 'digitando…' : conv.phone}</p>
                </div>
                <select value={conv.status} onChange={(e) => { api.setConversationStatus(conv.id, e.target.value as ConversationStatus); toast.success('Status da conversa', e.target.value); }} aria-label="Status da conversa" className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs font-semibold">
                  {(['Aberta', 'Aguardando cliente', 'Resolvida'] as ConversationStatus[]).map((x) => <option key={x}>{x}</option>)}
                </select>
                <IconButton icon={Phone} label="Ligar (simulado)" onClick={() => toast.info('Chamada simulada', conv.phone)} />
              </header>
              <div className="scrollbar-thin flex-1 space-y-2 overflow-y-auto px-4 py-4" style={{ backgroundImage: 'radial-gradient(#e7e1d6 1px, transparent 1px)', backgroundSize: '18px 18px' }}>
                {conv.messages.map((m) =>
                  m.from === 'sistema' ? (
                    <p key={m.id} className="mx-auto w-fit rounded-lg bg-sun-100 px-3 py-1 text-center text-[11px] font-medium text-amber-800">{m.text}</p>
                  ) : (
                    <div key={m.id} className={cls('flex', m.from === 'atendente' ? 'justify-end' : 'justify-start')}>
                      <div className={cls('max-w-[82%] rounded-2xl px-3.5 py-2 text-sm shadow-sm sm:max-w-[70%]', m.from === 'atendente' ? 'rounded-tr-sm bg-[#D9FDD3]' : 'rounded-tl-sm bg-white')}>
                        {m.quote && (
                          <div className="mb-2 overflow-hidden rounded-xl border border-emerald-200 bg-white">
                            {m.quote.offsetQuoteId ? (
                              <button type="button" onClick={() => setOffsetOpen(m.quote!.offsetQuoteId!)} className="flex w-full items-center gap-2 bg-gradient-to-r from-royal-600 to-grape-600 px-3 py-2 text-left text-xs font-bold text-white" title="Abrir ficha interna do orçamento"><FileText className="h-3.5 w-3.5" /> {m.quote.title ?? 'Orçamento PrintFlow'}</button>
                            ) : (
                              <div className="flex items-center gap-2 bg-gradient-to-r from-royal-600 to-grape-600 px-3 py-2 text-xs font-bold text-white"><FileText className="h-3.5 w-3.5" /> Orçamento PrintFlow</div>
                            )}
                            <div className="p-3">
                              <p className="font-bold">{m.quote.productName}</p>
                              <ul className="mt-1 text-xs text-ink-soft">{m.quote.summary.map((s) => <li key={s}>• {s}</li>)}</ul>
                              <div className="mt-2 flex items-end justify-between border-t border-dashed pt-2">
                                <span className="text-xs text-ink-soft">Prazo: {m.quote.days} dias úteis</span>
                                <span className="text-lg font-extrabold text-royal-700">{money(m.quote.total)}</span>
                              </div>
                            </div>
                          </div>
                        )}
                        <p className="whitespace-pre-line">{m.text}</p>
                        <p className="mt-0.5 flex items-center justify-end gap-1 text-[10px] text-ink-muted">{m.auto && <span className="mr-1 rounded bg-white/70 px-1 font-semibold text-emerald-700">automática</span>}{fmtTime(m.at)} {m.from === 'atendente' && <CheckCheck className="h-3 w-3 text-sky-500" />}</p>
                      </div>
                    </div>
                  ),
                )}
                {typing && <div className="w-fit rounded-2xl bg-white px-4 py-2 text-sm text-ink-muted shadow-sm">digitando…</div>}
                <div ref={endRef} />
              </div>

              <div className="flex flex-wrap gap-2 border-t border-slate-200 bg-white px-4 py-2">
                <Button size="sm" icon={FileText} onClick={() => setBuilder('quote')}>Criar orçamento</Button>
                {OFFSET_PERM.quote(user.role) && <Button size="sm" variant="outline" icon={Factory} onClick={() => setOffsetNew(true)}>Orçamento Offset</Button>}
                {offsetQuotes.map((oq) => (
                  <button key={oq.id} onClick={() => setOffsetOpen(oq.id)} className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-grape-50 px-2.5 text-xs font-semibold text-grape-700 ring-1 ring-grape-100 hover:bg-grape-100" aria-label={`Abrir ${oq.number}`}>
                    {oq.number.replace(/^ORC-OFF-\d{4}-/, 'OFF ')} · {oq.status}
                  </button>
                ))}
                <Button size="sm" variant="gradient" icon={Wand2} onClick={transform}>Transformar em pedido</Button>
                {order && <Button size="sm" variant="outline" icon={ShoppingBag} onClick={() => setDrawer(order.id)}>#{order.number}</Button>}
                {order && (
                  <Button size="sm" variant="outline" icon={Activity} onClick={() => {
                    const recs = db.receivables.filter((r) => r.orderId === order.id);
                    const pago = recs.filter((r) => r.status === 'Pago').reduce((a, r) => a + r.amount, 0);
                    const aberto = recs.filter((r) => ['Pendente', 'Atrasado'].includes(effectiveStatus(r))).reduce((a, r) => a + r.amount, 0);
                    api.sendMessage(conv.id, `📦 Pedido #${order.number}\nPagamento: ${order.commercialStatus}${pago ? ` (pago ${money(pago)})` : ''}${aberto ? ` · em aberto ${money(aberto)} via ${paymentLabel[order.paymentMethod]}` : ''}\nProdução: ${order.productionStatus}\nPrevisão: ${fmtDate(order.dueDate)}`);
                    toast.success('Status enviado ao cliente');
                  }}>Pagamento e produção</Button>
                )}
              </div>

              <div className="relative bg-white px-3 pb-3">
                {quick && (
                  <div className="absolute bottom-full left-3 right-3 mb-2 max-h-64 overflow-y-auto rounded-2xl border border-slate-100 bg-white p-2 shadow-2xl">
                    <p className="px-2 pb-1 text-[11px] font-semibold uppercase text-ink-muted">Respostas rápidas</p>
                    {db.settings.quickReplies.map((r) => (
                      <button key={r} onClick={() => send(r)} className="block w-full rounded-lg px-2 py-2 text-left text-sm hover:bg-emerald-50">{r}</button>
                    ))}
                  </div>
                )}
                <form onSubmit={(e) => { e.preventDefault(); send(); }} className="flex items-center gap-1 rounded-2xl bg-slate-100 p-1.5">
                  <IconButton type="button" icon={Zap} label="Respostas rápidas" onClick={() => setQuick((v) => !v)} className={quick ? 'text-emerald-600' : ''} />
                  <IconButton type="button" icon={Smile} label="Emojis" onClick={() => setText((t) => t + ' 😊')} />
                  <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Digite sua mensagem…" className="h-9 min-w-0 flex-1 bg-transparent px-2 text-sm focus:outline-none" />
                  <IconButton type="button" icon={Paperclip} label="Anexar (simulado)" onClick={() => toast.info('Anexos simulados nesta demo')} />
                  <button type="submit" aria-label="Enviar" className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500 text-white hover:bg-emerald-600 disabled:opacity-50" disabled={!text.trim()}>
                    <Send className="h-4 w-4" />
                  </button>
                </form>
              </div>
            </>
          ) : (
            <EmptyState icon={MessageCircle} title="Selecione uma conversa" description="Escolha um contato à esquerda para ver o histórico e responder." />
          )}
        </section>

        {/* Painel do cliente */}
        <aside className="hidden min-h-0 overflow-y-auto border-l border-slate-100 p-5 xl:block">
          {conv ? (
            <div className="space-y-5">
              <div className="text-center">
                <Avatar name={conv.name} color={conv.avatarColor} className="mx-auto h-16 w-16 text-lg" />
                <p className="mt-2 font-bold">{conv.name}</p>
                <p className="text-xs text-ink-soft">{conv.phone}</p>
                {customer ? <p className="mt-1 text-xs text-ink-muted">{customer.email} · {customer.city}</p> : <p className="mt-2 rounded-lg bg-sun-50 px-2 py-1 text-[11px] text-amber-700">Contato ainda não cadastrado — será criado ao gerar orçamento.</p>}
              </div>
              <div>
                <p className="mb-2 text-xs font-bold uppercase tracking-wide text-ink-muted">Pedido vinculado</p>
                {order ? (
                  <button onClick={() => setDrawer(order.id)} className="w-full rounded-xl border border-slate-100 p-3 text-left hover:border-royal-200">
                    <div className="flex items-center justify-between"><b>#{order.number}</b><span className="font-bold">{money(order.total)}</span></div>
                    <p className="truncate text-xs text-ink-soft">{order.items.map((i) => i.productName).join(', ')}</p>
                    <div className="mt-2 flex flex-wrap gap-1"><StatusBadge status={order.commercialStatus} /><StatusBadge status={order.productionStatus} /></div>
                  </button>
                ) : (
                  <p className="text-sm text-ink-soft">Nenhum pedido vinculado.</p>
                )}
              </div>
              <div>
                <p className="mb-2 text-xs font-bold uppercase tracking-wide text-ink-muted">Anexos recebidos</p>
                {conv.attachments?.length ? conv.attachments.map((a) => <button key={a} onClick={() => toast.info('Download simulado', a)} className="flex w-full items-center gap-2 rounded-lg px-2 py-1 text-left text-sm hover:bg-slate-50"><Paperclip className="h-3.5 w-3.5 text-ink-muted" /><span className="truncate">{a}</span></button>) : <p className="mb-3 text-sm text-ink-soft">Nenhum anexo.</p>}
              </div>
              <div>
                <p className="mb-2 text-xs font-bold uppercase tracking-wide text-ink-muted">Histórico do cliente</p>
                {history.length ? (
                  <ul className="space-y-2">
                    {history.map((o) => (
                      <li key={o.id}>
                        <button onClick={() => setDrawer(o.id)} className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-sm hover:bg-slate-50">
                          <span>#{o.number} <span className="text-xs text-ink-muted">{fmtDate(o.createdAt)}</span></span>
                          <span className="font-semibold">{money(o.total)}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-ink-soft">Sem pedidos anteriores.</p>
                )}
              </div>
              {customer?.notes && <div className="rounded-xl bg-sun-50 p-3 text-xs text-amber-800"><b>Obs.:</b> {customer.notes}</div>}
            </div>
          ) : (
            <p className="text-sm text-ink-muted">Detalhes do cliente aparecem aqui.</p>
          )}
        </aside>
      </div>

      {conv && (
        <QuoteBuilder
          open={!!builder}
          onClose={() => setBuilder(null)}
          preset={{ customerId: conv.customerId, name: conv.name, phone: conv.phone }}
          conversationId={conv.id}
          sendLabel={builder === 'order' ? 'Criar pedido e vincular' : 'Salvar e enviar na conversa'}
          onCreated={(o, b) => {
            api.sendMessage(conv.id, builder === 'order' ? 'Segue o resumo do seu pedido 👇' : 'Segue o seu orçamento 👇 Qualquer ajuste é só falar!', { productName: o.items[0].productName, summary: b.summary, total: b.total, days: b.days, orderId: o.id });
            if (builder === 'order') {
              api.convertQuote(o.id);
              api.sendMessage(conv.id, `Pedido #${o.number} criado · conta a receber gerada`, undefined, 'sistema');
              toast.success(`Pedido #${o.number} criado e vinculado`, 'Conta a receber gerada.');
            }
            simulateReply(conv.id);
          }}
        />
      )}
      <OrderDrawer orderId={drawer} onClose={() => setDrawer(null)} />
      {conv && <OffsetQuoteModal open={offsetNew} onClose={() => setOffsetNew(false)} conversationId={conv.id} onSaved={(q) => setOffsetOpen(q.id)} />}
      <OffsetQuotePanel quoteId={offsetOpen} onClose={() => setOffsetOpen(null)} />
    </div>
  );
}
