'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { errorMessage, get, patch, post } from '@/lib/api';
import { fmtDateTime, fmtRelative } from '@/lib/format';
import { Confirm, Dialog } from '../Dialog';
import { Icon } from '../Icon';
import { useToast } from '../Toast';
import { Empty, ErrorBox, Loading } from '../ui';
import { useChannels } from './BotFlow';

type Channel = { id: string; kind: 'whatsapp_cloud' | 'sandbox'; name: string; displayPhone: string | null; externalPhoneId: string | null; wabaId: string | null; status: string; isDefault: boolean; hasCredentials: boolean; verifyToken: string; webhookUrl: string; lastWebhookAt: string | null; lastError: string | null };
type Health = { status: string; lastWebhookAt: string | null; lastError: string | null; failedEvents: number; pendingEvents: number; failedMessages24h: number; sent24h: number; received24h: number };

export function Channels() {
  const ch = useChannels();
  const [edit, setEdit] = useState<Channel | 'new' | null>(null);
  if (ch.isLoading) return <Loading />;
  if (ch.error) return <ErrorBox error={ch.error} />;
  return (
    <>
      <section className="fv-card">
        <div className="fv-card-titulo"><h2>Números de WhatsApp</h2><button className="fv-btn fv-prim" onClick={() => setEdit('new')}><Icon name="mais" />Novo número</button></div>
        <div className="fv-msg fv-info"><Icon name="info" /><span>Produção usa exclusivamente a <strong>API oficial do WhatsApp (Cloud API / Meta)</strong>. O simulador existe apenas para desenvolvimento e testes.</span></div>
        {!ch.data!.length ? <Empty icon="whatsapp" title="Nenhum número cadastrado" /> : ch.data!.map((c: Channel) => <ChannelCard key={c.id} c={c} onEdit={() => setEdit(c)} />)}
      </section>
      <Integrations />
      {edit ? <ChannelForm ch={edit === 'new' ? null : edit} onClose={() => setEdit(null)} /> : null}
    </>
  );
}

function Copy({ label, value }: { label: string; value: string }) {
  const toast = useToast();
  return (
    <div className="fv-campo">
      <span className="fv-rotulo">{label}</span>
      <div className="at-copiar"><code>{value}</code><button type="button" className="fv-btn fv-discreto at-btn-ic" aria-label={`Copiar ${label}`} onClick={() => { navigator.clipboard.writeText(value); toast('Copiado.'); }}><Icon name="copia" /></button></div>
    </div>
  );
}

function ChannelCard({ c, onEdit }: { c: Channel; onEdit: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [rotate, setRotate] = useState(false);
  const [sim, setSim] = useState(false);
  const health = useQuery({ queryKey: ['channel-health', c.id], queryFn: () => get<Health>(`/channels/${c.id}/health`), enabled: open, refetchInterval: open ? 30_000 : false });
  const rot = useMutation({ mutationFn: () => post(`/channels/${c.id}/rotate-webhook`), onSuccess: () => { qc.invalidateQueries({ queryKey: ['channels'] }); setRotate(false); toast('Novo endereço gerado. Atualize a configuração no painel da Meta.', 'alerta'); } });
  const sync = useMutation({ mutationFn: () => post<{ count: number }>(`/channels/${c.id}/templates/sync`), onSuccess: (r) => { qc.invalidateQueries({ queryKey: ['templates', c.id] }); toast(`${r.count} modelo(s) sincronizado(s).`); }, onError: (e) => toast(errorMessage(e), 'erro') });
  return (
    <div className="at-canal">
      <div className="at-canal-cab">
        <Icon name={c.kind === 'sandbox' ? 'x-play' : 'whatsapp'} />
        <div className="at-flex1">
          <strong>{c.name}</strong> {c.isDefault ? <span className="fv-tag fv-info">padrão</span> : null} {c.kind === 'sandbox' ? <span className="fv-tag fv-alerta">simulador</span> : null}
          <span className={`fv-tag ${c.status === 'active' ? 'fv-ok' : ''} at-ml`}>{c.status === 'active' ? 'ativo' : 'desativado'}</span>
          <div className="fv-mudo">{c.displayPhone ?? '—'} · último evento {c.lastWebhookAt ? fmtRelative(c.lastWebhookAt) : 'nunca'}</div>
          {c.lastError ? <div className="at-erro-txt">{c.lastError}</div> : null}
        </div>
        <button className="fv-btn fv-discreto" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? 'Ocultar' : 'Detalhes'}</button>
        <button className="fv-btn fv-discreto at-btn-ic" aria-label={`Editar ${c.name}`} onClick={onEdit}><Icon name="x-editar" /></button>
      </div>
      {open ? (
        <div className="at-canal-corpo">
          {c.kind === 'whatsapp_cloud' ? (
            <>
              <p className="fv-mudo">No painel do app da Meta (WhatsApp › Configuração), informe a URL de callback e o token de verificação abaixo e assine o campo <code>messages</code>.</p>
              <Copy label="URL de callback" value={c.webhookUrl} />
              <Copy label="Token de verificação" value={c.verifyToken} />
              {!c.hasCredentials ? <div className="fv-msg fv-alerta"><Icon name="alerta" /><span>Credenciais não informadas. Edite o número para incluir o token de acesso e o App Secret.</span></div> : null}
            </>
          ) : null}
          {health.data ? (
            <div className="at-kpis-mini">
              <div><span>Enviadas 24h</span><strong>{health.data.sent24h}</strong></div>
              <div><span>Recebidas 24h</span><strong>{health.data.received24h}</strong></div>
              <div><span>Falhas de envio 24h</span><strong>{health.data.failedMessages24h}</strong></div>
              <div><span>Eventos pendentes</span><strong>{health.data.pendingEvents}</strong></div>
              <div><span>Eventos com falha</span><strong>{health.data.failedEvents}</strong></div>
            </div>
          ) : health.isLoading ? <Loading /> : null}
          <div className="fv-acoes">
            {c.kind === 'whatsapp_cloud' ? <button className={`fv-btn${sync.isPending ? ' fv-carregando' : ''}`} onClick={() => sync.mutate()}><Icon name="recalc" />Sincronizar modelos</button> : null}
            {c.kind === 'sandbox' ? <button className="fv-btn" onClick={() => setSim(true)}><Icon name="x-mensagem" />Simular mensagem do cliente</button> : null}
            <button className="fv-btn fv-discreto" onClick={() => setRotate(true)}><Icon name="chave" />Gerar novo endereço de webhook</button>
          </div>
          <Templates channelId={c.id} />
        </div>
      ) : null}
      <Confirm open={rotate} onClose={() => setRotate(false)} title="Gerar novo endereço" text="O endereço e o token atuais deixarão de funcionar imediatamente. Use somente se houver suspeita de vazamento, e atualize o painel da Meta logo em seguida." danger busy={rot.isPending} onConfirm={() => rot.mutate()} confirmLabel="Gerar" />
      {sim ? <Simulator channelId={c.id} onClose={() => setSim(false)} /> : null}
    </div>
  );
}

function Templates({ channelId }: { channelId: string }) {
  const q = useQuery({ queryKey: ['templates', channelId], queryFn: () => get<{ id: string; name: string; language: string; category: string; status: string }[]>(`/channels/${channelId}/templates`) });
  if (!q.data?.length) return null;
  return (
    <details className="at-mt">
      <summary>Modelos aprovados ({q.data.length})</summary>
      <table className="fv-tabela"><thead><tr><th>Nome</th><th>Idioma</th><th>Categoria</th><th>Status</th></tr></thead>
        <tbody>{q.data.map((t) => <tr key={t.id}><td><code>{t.name}</code></td><td>{t.language}</td><td>{t.category}</td><td>{t.status}</td></tr>)}</tbody></table>
    </details>
  );
}

function Simulator({ channelId, onClose }: { channelId: string; onClose: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({ from: '5511999990001', name: 'Cliente de teste', text: '' });
  const send = useMutation({ mutationFn: () => post(`/channels/${channelId}/sandbox/inbound`, f), onSuccess: () => { toast('Mensagem recebida pelo simulador.'); setF({ ...f, text: '' }); }, onError: (e) => toast(errorMessage(e), 'erro') });
  return (
    <Dialog open onClose={onClose} title="Simulador (desenvolvimento)" actions={<><button className="fv-btn" onClick={onClose}>Fechar</button><button className={`fv-btn fv-prim${send.isPending ? ' fv-carregando' : ''}`} form="sim-form"><Icon name="enviar" />Enviar</button></>}>
      <form id="sim-form" onSubmit={(e) => { e.preventDefault(); send.mutate(); }}>
        <div className="at-form-grade">
          <div className="fv-campo"><label htmlFor="sm-f">Telefone (E.164 sem +)</label><input id="sm-f" required pattern="\d{10,15}" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></div>
          <div className="fv-campo"><label htmlFor="sm-n">Nome no perfil</label><input id="sm-n" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
        </div>
        <div className="fv-campo"><label htmlFor="sm-t">Mensagem</label><textarea id="sm-t" required rows={3} value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} /></div>
        <p className="fv-ajuda">A mensagem percorre o mesmo fluxo de um webhook real (deduplicação, protocolo, chatbot, distribuição).</p>
      </form>
    </Dialog>
  );
}

function ChannelForm({ ch, onClose }: { ch: Channel | null; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [f, setF] = useState({ kind: ch?.kind ?? 'whatsapp_cloud', name: ch?.name ?? '', displayPhone: ch?.displayPhone ?? '', externalPhoneId: ch?.externalPhoneId ?? '', wabaId: ch?.wabaId ?? '', accessToken: '', appSecret: '', isDefault: ch?.isDefault ?? false, status: ch?.status ?? 'active' });
  const save = useMutation({
    mutationFn: () => {
      const b: Record<string, unknown> = { name: f.name, displayPhone: f.displayPhone || null, externalPhoneId: f.externalPhoneId || null, wabaId: f.wabaId || null, isDefault: f.isDefault, status: f.status };
      if (f.accessToken) b.accessToken = f.accessToken;
      if (f.appSecret) b.appSecret = f.appSecret;
      return ch ? patch(`/channels/${ch.id}`, b) : post('/channels', { ...b, kind: f.kind });
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['channels'] }); toast('Número salvo.'); onClose(); },
    onError: (e) => toast(errorMessage(e), 'erro'),
  });
  const cloud = f.kind === 'whatsapp_cloud';
  return (
    <Dialog open onClose={onClose} title={ch ? `Editar ${ch.name}` : 'Novo número'} actions={<><button className="fv-btn" onClick={onClose}>Cancelar</button><button className={`fv-btn fv-prim${save.isPending ? ' fv-carregando' : ''}`} form="ch-form">Salvar</button></>}>
      <form id="ch-form" autoComplete="off" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        {!ch ? <div className="fv-campo"><label htmlFor="c-k">Tipo</label><select id="c-k" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as Channel['kind'] })}><option value="whatsapp_cloud">WhatsApp Cloud API (oficial)</option><option value="sandbox">Simulador (somente desenvolvimento)</option></select></div> : null}
        <div className="at-form-grade">
          <div className="fv-campo"><label htmlFor="c-n">Nome interno</label><input id="c-n" required minLength={2} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
          <div className="fv-campo"><label htmlFor="c-p">Número exibido</label><input id="c-p" value={f.displayPhone} onChange={(e) => setF({ ...f, displayPhone: e.target.value })} placeholder="+55 11 0000-0000" /></div>
          {cloud ? <>
            <div className="fv-campo"><label htmlFor="c-pid">Phone number ID</label><input id="c-pid" required value={f.externalPhoneId} onChange={(e) => setF({ ...f, externalPhoneId: e.target.value })} /></div>
            <div className="fv-campo"><label htmlFor="c-w">WhatsApp Business Account ID</label><input id="c-w" value={f.wabaId} onChange={(e) => setF({ ...f, wabaId: e.target.value })} /></div>
          </> : null}
        </div>
        {cloud ? <>
          <div className="fv-campo"><label htmlFor="c-t">Token de acesso permanente</label><input id="c-t" type="password" autoComplete="new-password" value={f.accessToken} onChange={(e) => setF({ ...f, accessToken: e.target.value })} placeholder={ch?.hasCredentials ? '•••••••• (mantido; preencha para substituir)' : 'Token do usuário do sistema'} /></div>
          <div className="fv-campo"><label htmlFor="c-s">App Secret</label><input id="c-s" type="password" autoComplete="new-password" value={f.appSecret} onChange={(e) => setF({ ...f, appSecret: e.target.value })} placeholder={ch?.hasCredentials ? '•••••••• (mantido; preencha para substituir)' : 'Usado para validar a assinatura dos webhooks'} /><div className="fv-ajuda">Armazenados criptografados (AES-256-GCM) e nunca exibidos novamente.</div></div>
        </> : null}
        <label className="fv-check"><input type="checkbox" checked={f.isDefault} onChange={(e) => setF({ ...f, isDefault: e.target.checked })} />Número padrão para novos atendimentos ativos</label>
        {ch ? <label className="fv-check at-mt"><input type="checkbox" checked={f.status === 'active'} onChange={(e) => setF({ ...f, status: e.target.checked ? 'active' : 'disabled' })} />Ativo</label> : null}
      </form>
    </Dialog>
  );
}

function Integrations() {
  const qc = useQueryClient();
  const toast = useToast();
  const [tab, setTab] = useState<'events' | 'messages' | 'queues'>('events');
  const events = useQuery({ queryKey: ['int-events'], queryFn: () => get<any[]>('/integrations/events?status=failed'), enabled: tab === 'events' });
  const msgs = useQuery({ queryKey: ['int-msgs'], queryFn: () => get<any[]>('/integrations/failed-messages'), enabled: tab === 'messages' });
  const queues = useQuery({ queryKey: ['int-queues'], queryFn: () => get<Record<string, Record<string, number>>>('/integrations/queues'), enabled: tab === 'queues', refetchInterval: tab === 'queues' ? 10_000 : false });
  const re = useMutation({ mutationFn: (id: string) => post(`/integrations/events/${id}/reprocess`), onSuccess: () => { qc.invalidateQueries({ queryKey: ['int-events'] }); toast('Evento reenviado para processamento.'); } });
  return (
    <section className="fv-card">
      <h2>Monitoramento da integração</h2>
      <div className="fv-abas" role="tablist">
        <button role="tab" aria-selected={tab === 'events'} onClick={() => setTab('events')}>Eventos com falha</button>
        <button role="tab" aria-selected={tab === 'messages'} onClick={() => setTab('messages')}>Mensagens não enviadas</button>
        <button role="tab" aria-selected={tab === 'queues'} onClick={() => setTab('queues')}>Filas</button>
      </div>
      {tab === 'events' ? (events.isLoading ? <Loading /> : events.error ? <ErrorBox error={events.error} /> : !events.data?.length ? <Empty icon="ok" title="Nenhum evento com falha" /> : (
        <table className="fv-tabela"><thead><tr><th>Recebido</th><th>Tentativas</th><th>Erro</th><th /></tr></thead>
          <tbody>{events.data.map((e) => <tr key={e.id}><td>{fmtDateTime(e.receivedAt)}</td><td>{e.attempts}</td><td className="at-erro-txt">{e.error}</td><td className="at-tabela-acoes"><button className="fv-btn fv-discreto" onClick={() => re.mutate(e.id)}><Icon name="recalc" />Reprocessar</button></td></tr>)}</tbody></table>
      )) : null}
      {tab === 'messages' ? (msgs.isLoading ? <Loading /> : !msgs.data?.length ? <Empty icon="ok" title="Nenhuma mensagem com falha" /> : (
        <table className="fv-tabela"><thead><tr><th>Quando</th><th>Protocolo</th><th>Autor</th><th>Erro</th></tr></thead>
          <tbody>{msgs.data.map((m) => <tr key={m.id}><td>{fmtDateTime(m.createdAt)}</td><td>{m.ticket ? <a href={`/atendimentos?t=${m.ticketId}`}>{m.ticket.protocol}</a> : '—'}</td><td>{m.authorName ?? '—'}</td><td className="at-erro-txt">{m.error}</td></tr>)}</tbody></table>
      )) : null}
      {tab === 'queues' ? (queues.isLoading ? <Loading /> : !queues.data || !Object.keys(queues.data).length ? <Empty icon="info" title="Filas executadas em processo (desenvolvimento)" /> : (
        <table className="fv-tabela"><thead><tr><th>Fila</th><th>Aguardando</th><th>Em execução</th><th>Agendados</th><th>Falhas</th></tr></thead>
          <tbody>{Object.entries(queues.data).map(([k, v]) => <tr key={k}><td><code>{k}</code></td><td>{v.waiting ?? 0}</td><td>{v.active ?? 0}</td><td>{v.delayed ?? 0}</td><td>{v.failed ?? 0}</td></tr>)}</tbody></table>
      )) : null}
    </section>
  );
}
