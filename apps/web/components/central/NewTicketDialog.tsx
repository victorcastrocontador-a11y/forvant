'use client';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { errorMessage, get, post } from '@/lib/api';
import { fmtPhone } from '@/lib/format';
import { useDepartments } from '@/lib/queries';
import { useMe } from '@/lib/session';
import { Dialog } from '../Dialog';
import { useToast } from '../Toast';

type C = { id: string; name: string; phones: { e164: string }[]; companies: { companyId: string; company: { legalName: string; tradeName: string | null } }[] };

export function NewTicketDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const me = useMe();
  const toast = useToast();
  const deps = useDepartments();
  const [q, setQ] = useState('');
  const [contact, setContact] = useState<C | null>(null);
  const [companyId, setCompanyId] = useState('');
  const [dep, setDep] = useState(me.departmentIds[0] ?? '');
  const [subject, setSubject] = useState('');
  const [priority, setPriority] = useState('normal');
  const [busy, setBusy] = useState(false);
  const search = useQuery({ queryKey: ['contacts', 'pick', q], queryFn: () => get<{ data: C[] }>('/contacts', { q }), enabled: q.trim().length >= 2 });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!contact) return;
    setBusy(true);
    try {
      const t = await post<{ id: string }>('/tickets', { contactId: contact.id, departmentId: dep, companyId: companyId || null, subject: subject || null, priority });
      onCreated(t.id);
    } catch (err) {
      toast(errorMessage(err), 'erro');
      setBusy(false);
    }
  }

  return (
    <Dialog open onClose={onClose} title="Novo atendimento" wide>
      <form onSubmit={submit}>
        {!contact ? (
          <div className="fv-campo">
            <label htmlFor="nt-q">Cliente</label>
            <input id="nt-q" autoFocus placeholder="Busque por nome, telefone, CPF ou empresa" value={q} onChange={(e) => setQ(e.target.value)} />
            {search.data ? (
              <ul className="at-escolha at-mt">
                {search.data.data.length ? search.data.data.map((c) => (
                  <li key={c.id}><button type="button" onClick={() => { setContact(c); setCompanyId(c.companies.length === 1 ? c.companies[0].companyId : ''); }}>
                    <span>{c.name}</span><small>{fmtPhone(c.phones[0]?.e164)}{c.companies[0] ? ` · ${c.companies[0].company.tradeName || c.companies[0].company.legalName}` : ''}</small>
                  </button></li>
                )) : <li className="fv-mudo at-p">Nenhum cliente encontrado. Cadastre-o em Clientes.</li>}
              </ul>
            ) : null}
          </div>
        ) : (
          <>
            <div className="fv-campo">
              <span className="fv-rotulo">Cliente</span>
              <div className="at-escolhido"><strong>{contact.name}</strong> <span>{fmtPhone(contact.phones[0]?.e164)}</span><button type="button" className="fv-btn fv-discreto fv-peq" onClick={() => setContact(null)}>Trocar</button></div>
            </div>
            {contact.companies.length ? (
              <div className="fv-campo">
                <label htmlFor="nt-co">Empresa</label>
                <select id="nt-co" value={companyId} onChange={(e) => setCompanyId(e.target.value)}>
                  <option value="">Não informar</option>
                  {contact.companies.map((c) => <option key={c.companyId} value={c.companyId}>{c.company.tradeName || c.company.legalName}</option>)}
                </select>
              </div>
            ) : null}
            <div className="fv-grade fv-g2 at-gap-12">
              <div className="fv-campo">
                <label htmlFor="nt-dep">Departamento</label>
                <select id="nt-dep" value={dep} onChange={(e) => setDep(e.target.value)} required>
                  <option value="">Selecione…</option>
                  {deps.data?.filter((d) => d.active).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              </div>
              <div className="fv-campo">
                <label htmlFor="nt-pr">Prioridade</label>
                <select id="nt-pr" value={priority} onChange={(e) => setPriority(e.target.value)}>
                  <option value="low">Baixa</option><option value="normal">Normal</option><option value="high">Alta</option><option value="urgent">Urgente</option>
                </select>
              </div>
            </div>
            <div className="fv-campo"><label htmlFor="nt-s">Assunto</label><input id="nt-s" maxLength={300} value={subject} onChange={(e) => setSubject(e.target.value)} /></div>
            <p className="fv-mudo">Se o cliente não escreveu nas últimas 24 horas, a primeira mensagem precisa ser um modelo aprovado do WhatsApp.</p>
          </>
        )}
        <div className="fv-dialogo-acoes">
          <button type="button" className="fv-btn" onClick={onClose}>Cancelar</button>
          <button type="submit" className={`fv-btn fv-prim${busy ? ' fv-carregando' : ''}`} disabled={!contact || !dep || busy}>Abrir protocolo</button>
        </div>
      </form>
    </Dialog>
  );
}
