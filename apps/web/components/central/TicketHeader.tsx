'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { del, errorMessage, get, post, put } from '@/lib/api';
import { fmtDue, fmtPhone, MANUAL_STATUSES, STATUS_LABELS, USER_STATUS_LABELS } from '@/lib/format';
import { deptName, useDepartments } from '@/lib/queries';
import { useCan, useMe } from '@/lib/session';
import type { TicketDetail } from '@/lib/types';
import { Dialog } from '../Dialog';
import { Icon } from '../Icon';
import { useToast } from '../Toast';
import { Avatar, PriorityTag, Presence, StatusTag } from '../ui';

const FINAL = ['resolved', 'closed', 'cancelled'];

export function TicketHeader({ t, onBack, onToggleInfo, infoOpen, templateOpen, setTemplateOpen }: {
  t: TicketDetail; onBack: () => void; onToggleInfo: () => void; infoOpen: boolean; templateOpen: boolean; setTemplateOpen: (v: boolean) => void;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const can = useCan();
  const me = useMe();
  const deps = useDepartments();
  const [dlg, setDlg] = useState<null | 'transfer' | 'status' | 'close' | 'reopen' | 'assign'>(null);
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const h = (e: MouseEvent) => { if (!menuRef.current?.contains(e.target as Node)) setMenu(false); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [menu]);

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['ticket', t.id] });
    qc.invalidateQueries({ queryKey: ['timeline', t.id] });
    qc.invalidateQueries({ queryKey: ['tickets'] });
    qc.invalidateQueries({ queryKey: ['counters'] });
  };
  const act = useMutation({
    mutationFn: ({ path, body, method = 'POST' }: { path: string; body?: unknown; method?: string }) => (method === 'PUT' ? put(path, body) : method === 'DELETE' ? del(path) : post(path, body)),
    onSuccess: (_d, v) => { refresh(); setDlg(null); if (v.path.endsWith('/claim')) toast('Atendimento assumido.'); },
    onError: (e) => toast(errorMessage(e), 'erro'),
  });

  const final = FINAL.includes(t.status);
  const due = t.firstHumanResponseAt ? fmtDue(t.dueAt) : fmtDue(t.firstResponseDueAt);
  const phone = t.contact.phones.find((p) => p.isPrimary)?.e164 ?? t.contact.phones[0]?.e164;

  return (
    <header className="at-chat-cab">
      <button className="fv-btn fv-discreto at-btn-ic at-so-celular" onClick={onBack} aria-label="Voltar para a lista"><Icon name="x-voltar" /></button>
      <Avatar name={t.contact.name} tone="cliente" size={42} />
      <div className="at-chat-quem">
        <div className="at-chat-l1">
          <strong>{t.contact.name}</strong>
          <button className="at-protocolo" title="Copiar protocolo" onClick={() => { navigator.clipboard?.writeText(t.protocol); toast('Protocolo copiado.'); }}>{t.protocol}</button>
          <StatusTag status={t.status} />
          <PriorityTag priority={t.priority} />
        </div>
        <div className="at-chat-l2">
          <span>{fmtPhone(phone)}</span>
          {t.company ? <span>· {t.company.tradeName || t.company.legalName}</span> : null}
          <span>· {deptName(deps.data, t.currentDepartmentId)}</span>
          <span>· {t.assignee ? t.assignee.displayName : 'sem responsável'}</span>
          {due && !final ? <span className={due.overdue && !t.slaPausedSince ? 'at-atrasado' : ''}>· {t.slaPausedSince ? 'prazo pausado' : `prazo ${due.text}`}</span> : null}
        </div>
      </div>

      <div className="at-chat-acoes">
        {t.permissions.claim && !final ? <button className={`fv-btn fv-prim fv-peq${act.isPending ? ' fv-carregando' : ''}`} onClick={() => act.mutate({ path: `/tickets/${t.id}/claim` })}><Icon name="x-mao" />Assumir</button> : null}
        {t.permissions.manage && !final && can('ticket.transfer') ? <button className="fv-btn fv-peq" onClick={() => setDlg('transfer')}><Icon name="x-transferir" /><span className="at-rot-acao">Transferir</span></button> : null}
        {t.permissions.manage && !final ? <button className="fv-btn fv-peq" onClick={() => setDlg('close')}><Icon name="ok" /><span className="at-rot-acao">Encerrar</span></button> : null}
        {final && t.status !== 'cancelled' && (t.permissions.supervise || t.assignee?.id === me.id) ? <button className="fv-btn fv-peq" onClick={() => setDlg('reopen')}><Icon name="x-reabrir" />Reabrir</button> : null}
        <button className="fv-btn fv-discreto at-btn-ic" title={t.favorite ? 'Remover dos favoritos' : 'Favoritar'} aria-pressed={t.favorite} onClick={() => act.mutate({ path: `/tickets/${t.id}/favorite`, method: t.favorite ? 'DELETE' : 'PUT' })}>
          <Icon name={t.favorite ? 'x-estrela-cheia' : 'x-estrela'} className={`fv-ic${t.favorite ? ' at-favorito' : ''}`} />
        </button>
        <div className="at-pop-ancora" ref={menuRef}>
          <button className="fv-btn fv-discreto at-btn-ic" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(!menu)} aria-label="Mais ações" title="Mais ações"><Icon name="x-mais-vert" /></button>
          {menu ? (
            <div className="at-pop at-menu" role="menu">
              {t.permissions.manage && !final ? <button role="menuitem" onClick={() => { setMenu(false); setDlg('status'); }}><Icon name="relogio" />Alterar status</button> : null}
              {t.permissions.supervise && !final ? <button role="menuitem" onClick={() => { setMenu(false); setDlg('assign'); }}><Icon name="usuarios" />Atribuir a…</button> : null}
              {t.permissions.reply && !final && !t.windowOpen ? <button role="menuitem" onClick={() => { setMenu(false); setTemplateOpen(true); }}><Icon name="documentos" />Enviar modelo</button> : null}
              {t.permissions.manage && !t.isCurrent && !final ? <button role="menuitem" onClick={() => { setMenu(false); act.mutate({ path: `/tickets/${t.id}/current` }); }}><Icon name="x-link" />Receber as próximas mensagens neste protocolo</button> : null}
              <button role="menuitem" onClick={() => { setMenu(false); onToggleInfo(); }}><Icon name="info" />{infoOpen ? 'Ocultar' : 'Mostrar'} dados do cliente</button>
            </div>
          ) : null}
        </div>
      </div>

      {dlg === 'transfer' ? <TransferDialog t={t} onClose={() => setDlg(null)} onDone={() => { refresh(); setDlg(null); toast('Atendimento transferido.'); }} /> : null}
      {dlg === 'status' ? <StatusDialog t={t} onClose={() => setDlg(null)} onSubmit={(b) => act.mutate({ path: `/tickets/${t.id}/status`, body: b })} busy={act.isPending} /> : null}
      {dlg === 'close' ? <CloseDialog onClose={() => setDlg(null)} onSubmit={(b) => act.mutate({ path: `/tickets/${t.id}/close`, body: b })} busy={act.isPending} /> : null}
      {dlg === 'reopen' ? <ReasonDialog title="Reabrir protocolo" label="Motivo da reabertura" confirm="Reabrir" onClose={() => setDlg(null)} onSubmit={(reason) => act.mutate({ path: `/tickets/${t.id}/reopen`, body: { reason } })} busy={act.isPending} /> : null}
      {dlg === 'assign' ? <AssignDialog t={t} onClose={() => setDlg(null)} onSubmit={(userId) => act.mutate({ path: `/tickets/${t.id}/assign`, body: { userId } })} busy={act.isPending} /> : null}
      {templateOpen ? <TemplateDialog t={t} onClose={() => setTemplateOpen(false)} onDone={() => { refresh(); setTemplateOpen(false); toast('Modelo enviado.'); }} /> : null}
    </header>
  );
}

function TransferDialog({ t, onClose, onDone }: { t: TicketDetail; onClose: () => void; onDone: () => void }) {
  const deps = useDepartments();
  const toast = useToast();
  const [dep, setDep] = useState('');
  const [user, setUser] = useState('');
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const target = deps.data?.find((d) => d.id === dep);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await post(`/tickets/${t.id}/transfer`, { toDepartmentId: dep || null, toUserId: user || null, reason, note: note || null });
      onDone();
    } catch (err) {
      toast(errorMessage(err), 'erro');
      setBusy(false);
    }
  }
  return (
    <Dialog open onClose={onClose} title={`Transferir ${t.protocol}`}>
      <form onSubmit={submit}>
        <p className="fv-mudo at-mb">O protocolo, o histórico e as anotações são mantidos. O cliente recebe a mensagem automática de transferência.</p>
        <div className="fv-campo">
          <label htmlFor="tr-dep">Departamento de destino</label>
          <select id="tr-dep" value={dep} onChange={(e) => { setDep(e.target.value); setUser(''); }} required={!user}>
            <option value="">Selecione…</option>
            {deps.data?.filter((d) => d.active).map((d) => <option key={d.id} value={d.id}>{d.name}{d.id === t.currentDepartmentId ? ' (atual)' : ''}</option>)}
          </select>
        </div>
        <div className="fv-campo">
          <label htmlFor="tr-user">Atendente (opcional)</label>
          <select id="tr-user" value={user} onChange={(e) => setUser(e.target.value)} disabled={!target}>
            <option value="">Distribuição automática do departamento</option>
            {target?.members.filter((m) => m.user.active).map((m) => <option key={m.userId} value={m.userId}>{m.user.displayName} — {USER_STATUS_LABELS[m.user.status] ?? m.user.status}</option>)}
          </select>
        </div>
        <div className="fv-campo"><label htmlFor="tr-reason">Motivo</label><input id="tr-reason" required minLength={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ex.: assunto de folha de pagamento" /></div>
        <div className="fv-campo"><label htmlFor="tr-note">Anotação interna para quem recebe (opcional)</label><textarea id="tr-note" rows={3} maxLength={5000} value={note} onChange={(e) => setNote(e.target.value)} /></div>
        <div className="fv-dialogo-acoes">
          <button type="button" className="fv-btn" onClick={onClose}>Cancelar</button>
          <button type="submit" className={`fv-btn fv-prim${busy ? ' fv-carregando' : ''}`} disabled={busy || !dep}>Transferir</button>
        </div>
      </form>
    </Dialog>
  );
}

function StatusDialog({ t, onClose, onSubmit, busy }: { t: TicketDetail; onClose: () => void; onSubmit: (b: { status: string; reason?: string; scheduledFor?: string }) => void; busy: boolean }) {
  const [status, setStatus] = useState<string>(MANUAL_STATUSES.includes(t.status as never) ? t.status : 'in_progress');
  const [reason, setReason] = useState('');
  const [when, setWhen] = useState('');
  return (
    <Dialog open onClose={onClose} title="Alterar status">
      <form onSubmit={(e) => { e.preventDefault(); onSubmit({ status, reason: reason || undefined, scheduledFor: status === 'scheduled' && when ? new Date(when).toISOString() : undefined }); }}>
        <div className="fv-campo">
          <label htmlFor="st">Novo status</label>
          <select id="st" value={status} onChange={(e) => setStatus(e.target.value)}>
            {MANUAL_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
          </select>
          {status === 'awaiting_customer' || status === 'scheduled' ? <div className="fv-ajuda">O prazo de SLA fica pausado neste status (conforme a política configurada).</div> : null}
        </div>
        {status === 'scheduled' ? <div className="fv-campo"><label htmlFor="st-when">Retomar em</label><input id="st-when" type="datetime-local" required value={when} onChange={(e) => setWhen(e.target.value)} /></div> : null}
        <div className="fv-campo"><label htmlFor="st-r">Observação (opcional)</label><input id="st-r" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></div>
        <div className="fv-dialogo-acoes">
          <button type="button" className="fv-btn" onClick={onClose}>Cancelar</button>
          <button type="submit" className={`fv-btn fv-prim${busy ? ' fv-carregando' : ''}`} disabled={busy}>Salvar</button>
        </div>
      </form>
    </Dialog>
  );
}

function CloseDialog({ onClose, onSubmit, busy }: { onClose: () => void; onSubmit: (b: { reason: string; sendClosingMessage: boolean; sendSurvey: boolean }) => void; busy: boolean }) {
  const [reason, setReason] = useState('Solicitação atendida');
  const [msg, setMsg] = useState(true);
  const [survey, setSurvey] = useState(true);
  return (
    <Dialog open onClose={onClose} title="Encerrar atendimento">
      <form onSubmit={(e) => { e.preventDefault(); onSubmit({ reason, sendClosingMessage: msg, sendSurvey: survey }); }}>
        <div className="fv-campo"><label htmlFor="cl-r">Motivo do encerramento</label><input id="cl-r" required minLength={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></div>
        <label className="fv-check"><input type="checkbox" checked={msg} onChange={(e) => setMsg(e.target.checked)} />Enviar mensagem de encerramento ao cliente</label>
        <label className="fv-check at-mt"><input type="checkbox" checked={survey} onChange={(e) => setSurvey(e.target.checked)} />Enviar pesquisa de satisfação</label>
        <div className="fv-dialogo-acoes">
          <button type="button" className="fv-btn" onClick={onClose}>Cancelar</button>
          <button type="submit" className={`fv-btn fv-prim${busy ? ' fv-carregando' : ''}`} disabled={busy}>Encerrar</button>
        </div>
      </form>
    </Dialog>
  );
}

export function ReasonDialog({ title, label, confirm, onClose, onSubmit, busy }: { title: string; label: string; confirm: string; onClose: () => void; onSubmit: (r: string) => void; busy: boolean }) {
  const [reason, setReason] = useState('');
  return (
    <Dialog open onClose={onClose} title={title}>
      <form onSubmit={(e) => { e.preventDefault(); onSubmit(reason); }}>
        <div className="fv-campo"><label htmlFor="rs">{label}</label><input id="rs" required minLength={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} autoFocus /></div>
        <div className="fv-dialogo-acoes">
          <button type="button" className="fv-btn" onClick={onClose}>Cancelar</button>
          <button type="submit" className={`fv-btn fv-prim${busy ? ' fv-carregando' : ''}`} disabled={busy}>{confirm}</button>
        </div>
      </form>
    </Dialog>
  );
}

function AssignDialog({ t, onClose, onSubmit, busy }: { t: TicketDetail; onClose: () => void; onSubmit: (userId: string) => void; busy: boolean }) {
  const deps = useDepartments();
  const dep = deps.data?.find((d) => d.id === t.currentDepartmentId);
  const [user, setUser] = useState('');
  return (
    <Dialog open onClose={onClose} title="Atribuir atendimento">
      <form onSubmit={(e) => { e.preventDefault(); if (user) onSubmit(user); }}>
        <ul className="at-escolha">
          {dep?.members.filter((m) => m.user.active).map((m) => (
            <li key={m.userId}>
              <label className={user === m.userId ? 'at-ativo' : ''}>
                <input type="radio" name="assignee" value={m.userId} checked={user === m.userId} onChange={() => setUser(m.userId)} />
                <Presence status={m.user.status} />
                <span>{m.user.displayName}{m.userId === t.assignee?.id ? ' (atual)' : ''}</span>
                <small>{USER_STATUS_LABELS[m.user.status]}</small>
              </label>
            </li>
          )) ?? null}
        </ul>
        <div className="fv-dialogo-acoes">
          <button type="button" className="fv-btn" onClick={onClose}>Cancelar</button>
          <button type="submit" className={`fv-btn fv-prim${busy ? ' fv-carregando' : ''}`} disabled={busy || !user}>Atribuir</button>
        </div>
      </form>
    </Dialog>
  );
}

type Tpl = { id: string; name: string; language: string; category: string; status: string; components: { type: string; text?: string }[] };
function TemplateDialog({ t, onClose, onDone }: { t: TicketDetail; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const q = useQuery({ queryKey: ['templates', t.channelId], queryFn: () => get<Tpl[]>(`/channels/${t.channelId}/templates`) });
  const approved = q.data?.filter((x) => x.status === 'APPROVED') ?? [];
  const [sel, setSel] = useState<Tpl | null>(null);
  const [params, setParams] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const body = sel?.components.find((c) => c.type.toUpperCase() === 'BODY')?.text ?? '';
  const count = Math.max(0, ...Array.from(body.matchAll(/\{\{(\d+)\}\}/g)).map((m) => Number(m[1])));
  async function send() {
    if (!sel) return;
    setBusy(true);
    try {
      await post(`/tickets/${t.id}/messages/template`, { name: sel.name, language: sel.language, params });
      onDone();
    } catch (e) {
      toast(errorMessage(e), 'erro');
      setBusy(false);
    }
  }
  return (
    <Dialog open onClose={onClose} title="Enviar modelo aprovado" wide>
      {q.isLoading ? <p>Carregando modelos…</p> : !approved.length ? (
        <div className="fv-msg fv-alerta"><Icon name="alerta" /><span>Nenhum modelo aprovado neste número. O administrador pode sincronizar os modelos em Configurações › Canais.</span></div>
      ) : (
        <>
          <div className="fv-campo">
            <label htmlFor="tpl">Modelo</label>
            <select id="tpl" value={sel?.id ?? ''} onChange={(e) => { const s = approved.find((x) => x.id === e.target.value) ?? null; setSel(s); setParams([]); }}>
              <option value="">Selecione…</option>
              {approved.map((x) => <option key={x.id} value={x.id}>{x.name} ({x.language})</option>)}
            </select>
          </div>
          {sel ? (
            <>
              {Array.from({ length: count }, (_, i) => (
                <div className="fv-campo" key={i}><label htmlFor={`p${i}`}>Variável {`{{${i + 1}}}`}</label><input id={`p${i}`} value={params[i] ?? ''} onChange={(e) => { const p = [...params]; p[i] = e.target.value; setParams(p); }} required /></div>
              ))}
              <div className="at-previa-msg">{body.replace(/\{\{(\d+)\}\}/g, (_, n) => params[Number(n) - 1] || `{{${n}}}`)}</div>
            </>
          ) : null}
        </>
      )}
      <div className="fv-dialogo-acoes">
        <button className="fv-btn" onClick={onClose}>Cancelar</button>
        <button className={`fv-btn fv-prim${busy ? ' fv-carregando' : ''}`} disabled={!sel || busy || params.filter(Boolean).length < count} onClick={send}>Enviar modelo</button>
      </div>
    </Dialog>
  );
}
