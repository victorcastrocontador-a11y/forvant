'use client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { errorMessage, patch } from '@/lib/api';
import { fmtBytes, fmtCnpj, fmtCpf, fmtDate, fmtDateTime, fmtDue, fmtPhone, PRIORITY_LABELS, TAX_REGIMES } from '@/lib/format';
import { deptName, useDepartments, useTags } from '@/lib/queries';
import type { TicketDetail } from '@/lib/types';
import { Icon } from '../Icon';
import { useToast } from '../Toast';
import { StatusTag, TagChip } from '../ui';
import { openFile } from './Attachment';

export function InfoPanel({ t, onOpenTicket, onClose }: { t: TicketDetail; onOpenTicket: (id: string) => void; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const deps = useDepartments();
  const tags = useTags();
  const [subject, setSubject] = useState(t.subject ?? '');
  useEffect(() => setSubject(t.subject ?? ''), [t.id, t.subject]);

  const upd = useMutation({
    mutationFn: (b: Record<string, unknown>) => patch(`/tickets/${t.id}`, b),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['ticket', t.id] }); qc.invalidateQueries({ queryKey: ['tickets'] }); },
    onError: (e) => toast(errorMessage(e), 'erro'),
  });
  const manage = t.permissions.manage;
  const due = fmtDue(t.dueAt);
  const first = fmtDue(t.firstResponseDueAt);

  return (
    <aside className="at-col at-col-info" aria-label="Dados do cliente e do protocolo">
      <div className="at-info-cab">
        <strong>Detalhes</strong>
        <button className="fv-btn fv-discreto at-btn-ic" onClick={onClose} aria-label="Fechar painel"><Icon name="fechar" /></button>
      </div>
      <div className="at-info-rolagem">
        <section className="at-info-bloco">
          <h3 className="fv-sobre">Cliente</h3>
          <p className="at-info-nome">{t.contact.name}</p>
          <dl className="at-dl">
            {t.contact.phones.map((p) => <div key={p.e164}><dt>WhatsApp</dt><dd>{fmtPhone(p.e164)}{p.isPrimary && t.contact.phones.length > 1 ? ' (principal)' : ''}</dd></div>)}
            {t.contact.email ? <div><dt>E-mail</dt><dd>{t.contact.email}</dd></div> : null}
            {t.contact.cpf ? <div><dt>CPF</dt><dd>{fmtCpf(t.contact.cpf)}</dd></div> : null}
          </dl>
          {t.contact.tags.length ? <div className="at-etiquetas">{t.contact.tags.map((g) => <TagChip key={g.id} tag={g} />)}</div> : null}
          {t.contact.notes ? <p className="at-info-obs">{t.contact.notes}</p> : null}
          <Link className="fv-btn fv-peq at-mt" href={`/clientes?contato=${t.contact.id}`}><Icon name="usuarios" />Abrir cadastro</Link>
        </section>

        <section className="at-info-bloco">
          <h3 className="fv-sobre">Empresa do atendimento</h3>
          {t.contact.companies.length > 1 && manage ? (
            <select className="fv-input" value={t.companyId ?? ''} onChange={(e) => upd.mutate({ companyId: e.target.value || null })} aria-label="Empresa deste atendimento">
              <option value="">Não identificada</option>
              {t.contact.companies.map((c) => <option key={c.companyId} value={c.companyId}>{c.company.tradeName || c.company.legalName}</option>)}
            </select>
          ) : null}
          {t.company ? (
            <dl className="at-dl">
              <div><dt>Razão social</dt><dd>{t.company.legalName}</dd></div>
              {t.company.cnpj ? <div><dt>CNPJ</dt><dd>{fmtCnpj(t.company.cnpj)}</dd></div> : null}
              {t.company.taxRegime ? <div><dt>Regime</dt><dd>{TAX_REGIMES[t.company.taxRegime] ?? t.company.taxRegime}</dd></div> : null}
              {(() => {
                const link = t.contact.companies.find((c) => c.companyId === t.companyId);
                return link ? <div><dt>Vínculo</dt><dd>{link.role ?? 'Contato'} {link.verified ? <span className="fv-tag fv-ok at-tag-mini"><Icon name="ok" />verificado</span> : <span className="fv-tag fv-alerta at-tag-mini">não verificado</span>}</dd></div> : null;
              })()}
            </dl>
          ) : <p className="fv-mudo">{t.contact.companies.length ? 'Selecione a empresa acima.' : 'Cliente sem empresa vinculada.'}</p>}
          {t.company && !t.contact.companies.find((c) => c.companyId === t.companyId)?.verified ? (
            <div className="fv-msg fv-alerta at-mt"><Icon name="escudo" /><span>Vínculo não verificado: confirme a identidade antes de enviar documentos ou dados fiscais.</span></div>
          ) : null}
        </section>

        <section className="at-info-bloco">
          <h3 className="fv-sobre">Protocolo</h3>
          <div className="fv-campo">
            <label htmlFor="inf-assunto">Assunto</label>
            <input id="inf-assunto" value={subject} disabled={!manage} maxLength={300} onChange={(e) => setSubject(e.target.value)} onBlur={() => { if (subject !== (t.subject ?? '')) upd.mutate({ subject: subject || null }); }} />
          </div>
          <div className="fv-campo">
            <label htmlFor="inf-prio">Prioridade</label>
            <select id="inf-prio" value={t.priority} disabled={!manage} onChange={(e) => upd.mutate({ priority: e.target.value })}>
              {Object.entries(PRIORITY_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>
          <div className="fv-campo">
            <span className="fv-rotulo">Etiquetas</span>
            <div className="at-etiquetas">
              {tags.data?.map((g) => {
                const on = t.tags.some((x) => x.id === g.id);
                return (
                  <button key={g.id} type="button" disabled={!manage} className={`at-etiqueta at-etiqueta-btn${on ? ' at-on' : ''}`} style={{ ['--cor' as string]: g.color }} aria-pressed={on}
                    onClick={() => upd.mutate({ tagIds: on ? t.tags.filter((x) => x.id !== g.id).map((x) => x.id) : [...t.tags.map((x) => x.id), g.id] })}>
                    {g.name}
                  </button>
                );
              })}
            </div>
          </div>
          <dl className="at-dl">
            <div><dt>Departamento</dt><dd>{deptName(deps.data, t.currentDepartmentId)}</dd></div>
            <div><dt>Aberto em</dt><dd>{fmtDateTime(t.openedAt)}</dd></div>
            <div><dt>Canal</dt><dd>{t.conversation.channel.name}</dd></div>
            {!t.firstHumanResponseAt && first ? <div><dt>1ª resposta</dt><dd className={first.overdue ? 'at-atrasado' : ''}>{fmtDateTime(t.firstResponseDueAt)} ({first.text})</dd></div> : null}
            {due ? <div><dt>Prazo de solução</dt><dd className={due.overdue && !t.slaPausedSince ? 'at-atrasado' : ''}>{fmtDateTime(t.dueAt)}{t.slaPausedSince ? ' · pausado' : ` (${due.text})`}</dd></div> : null}
            {t.scheduledFor ? <div><dt>Agendado para</dt><dd>{fmtDateTime(t.scheduledFor)}</dd></div> : null}
            {t.closeReason ? <div><dt>Encerramento</dt><dd>{t.closeReason}</dd></div> : null}
            {t.rating ? <div><dt>Avaliação</dt><dd>{'★'.repeat(t.rating)}{'☆'.repeat(5 - t.rating)} {t.survey?.comment ? `“${t.survey.comment}”` : ''}</dd></div> : null}
          </dl>
        </section>

        {t.otherOpenTickets.length ? (
          <section className="at-info-bloco">
            <h3 className="fv-sobre">Outros protocolos abertos</h3>
            <ul className="at-info-lista">
              {t.otherOpenTickets.map((o) => (
                <li key={o.id}><button onClick={() => onOpenTicket(o.id)}><strong>{o.protocol}</strong><span>{deptName(deps.data, o.currentDepartmentId)}</span><StatusTag status={o.status} /></button></li>
              ))}
            </ul>
          </section>
        ) : null}

        <section className="at-info-bloco">
          <h3 className="fv-sobre">Histórico de protocolos</h3>
          <ul className="at-info-lista">
            {t.protocolHistory.map((h) => (
              <li key={h.id}>
                <button onClick={() => onOpenTicket(h.id)} aria-current={h.id === t.id ? 'true' : undefined} disabled={h.id === t.id}>
                  <strong>{h.protocol}</strong>
                  <span>{h.subject ?? deptName(deps.data, h.currentDepartmentId)} · {fmtDate(h.openedAt)}</span>
                  <StatusTag status={h.status} />
                </button>
              </li>
            ))}
          </ul>
        </section>

        <section className="at-info-bloco">
          <h3 className="fv-sobre">Documentos trocados</h3>
          {t.documents.length ? (
            <ul className="at-info-lista">
              {t.documents.map((d) => (
                <li key={d.id}><button onClick={() => openFile(d.id, false)}><Icon name="arquivo" /><strong>{d.fileName}</strong><span>{fmtDate(d.createdAt)} · {fmtBytes(d.sizeBytes)}</span></button></li>
              ))}
            </ul>
          ) : <p className="fv-mudo">Nenhum documento.</p>}
        </section>
      </div>
    </aside>
  );
}
