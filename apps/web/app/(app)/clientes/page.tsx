'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { api, del, errorMessage, get, patch, post, put } from '@/lib/api';
import { fmtCnpj, fmtCpf, fmtDate, fmtPhone, TAX_REGIMES } from '@/lib/format';
import { deptName, useDepartments, useTags, useUsers } from '@/lib/queries';
import { useCan } from '@/lib/session';
import type { Tag } from '@/lib/types';
import { Confirm, Dialog } from '@/components/Dialog';
import { Icon } from '@/components/Icon';
import { useToast } from '@/components/Toast';
import { Empty, ErrorBox, Loading, StatusTag, TagChip } from '@/components/ui';

type Phone = { e164: string; isPrimary: boolean };
type ContactRow = { id: string; name: string; cpf: string | null; email: string | null; notes: string | null; marketingOptIn: boolean; phones: Phone[]; tags: Tag[]; companies: { companyId: string; role: string | null; verified: boolean; scopes: string[]; company: { id: string; legalName: string; tradeName: string | null; cnpj: string | null } }[]; createdAt: string };
type ContactDetail = ContactRow & { tickets: { id: string; protocol: string; status: string; subject: string | null; openedAt: string; currentDepartmentId: string | null; assignee: { displayName: string } | null }[] };
type CompanyRow = { id: string; cnpj: string | null; legalName: string; tradeName: string | null; taxRegime: string | null; legalRepresentative: string | null; email: string | null; phone: string | null; responsibleDepartmentId: string | null; portfolioOwnerId: string | null; notes: string | null; tags: Tag[]; _count?: { contacts: number; tickets: number } };
type CompanyDetail = CompanyRow & { owners: { departmentId: string; userId: string }[]; contacts: { contactId: string; role: string | null; verified: boolean; scopes: string[]; contact: { id: string; name: string; phones: Phone[] } }[] };
type PageT<T> = { total: number; page: number; data: T[] };

const SCOPES = [{ k: 'fiscal', l: 'Fiscal' }, { k: 'contabil', l: 'Contábil' }, { k: 'pessoal', l: 'Pessoal' }, { k: 'financeiro', l: 'Financeiro' }, { k: 'societario', l: 'Societário' }];

function Clientes() {
  const sp = useSearchParams();
  const router = useRouter();
  const tab = sp.get('aba') === 'empresas' ? 'empresas' : 'contatos';
  const setTab = (t: string) => router.replace(`/clientes?aba=${t}`);
  return (
    <div className="at-pagina">
      <div className="fv-cabecalho-pagina">
        <div><h1>Clientes</h1><p className="fv-sub">Contatos (pessoas que falam pelo WhatsApp) e as empresas atendidas.</p></div>
        <div className="fv-abas" role="tablist">
          <button role="tab" aria-selected={tab === 'contatos'} onClick={() => setTab('contatos')}>Contatos</button>
          <button role="tab" aria-selected={tab === 'empresas'} onClick={() => setTab('empresas')}>Empresas</button>
        </div>
      </div>
      {tab === 'contatos' ? <Contacts openId={sp.get('contato')} /> : <Companies openId={sp.get('empresa')} />}
    </div>
  );
}
export default function ClientesPage() {
  return <Suspense><Clientes /></Suspense>;
}

function Pager({ page, total, size = 50, onPage }: { page: number; total: number; size?: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / size));
  if (pages <= 1) return null;
  return (
    <div className="fv-acoes at-p" style={{ justifyContent: 'flex-end' }}>
      <span className="fv-mudo">{total} registros · página {page} de {pages}</span>
      <button className="fv-btn fv-peq" disabled={page <= 1} onClick={() => onPage(page - 1)}>Anterior</button>
      <button className="fv-btn fv-peq" disabled={page >= pages} onClick={() => onPage(page + 1)}>Próxima</button>
    </div>
  );
}

// ------------------------------------------------------------------ contatos
function Contacts({ openId }: { openId: string | null }) {
  const can = useCan();
  const qc = useQueryClient();
  const toast = useToast();
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  const [page, setPage] = useState(1);
  const [view, setView] = useState<string | null>(openId);
  const [edit, setEdit] = useState<ContactRow | 'new' | null>(null);
  const [importing, setImporting] = useState(false);
  useEffect(() => { const t = setTimeout(() => { setDebounced(q); setPage(1); }, 300); return () => clearTimeout(t); }, [q]);
  useEffect(() => setView(openId), [openId]);
  const list = useQuery({ queryKey: ['contacts', debounced, page], queryFn: () => get<PageT<ContactRow>>('/contacts', { q: debounced || undefined, page }) });

  return (
    <>
      <div className="fv-ferramentas">
        <div className="fv-busca"><Icon name="busca" /><input className="fv-input" type="search" placeholder="Nome, telefone, CPF, e-mail ou empresa" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar contatos" /></div>
        <div className="fv-acoes" style={{ marginLeft: 'auto' }}>
          {can('contact.import') ? <button className="fv-btn" onClick={() => setImporting(true)}><Icon name="upload" />Importar CSV</button> : null}
          {can('contact.write') ? <button className="fv-btn fv-prim" onClick={() => setEdit('new')}><Icon name="mais" />Novo contato</button> : null}
        </div>
      </div>
      <section className="fv-card fv-flush">
        {list.isLoading ? <Loading /> : list.error ? <ErrorBox error={list.error} /> : !list.data!.data.length ? <Empty icon="pessoas" title="Nenhum contato encontrado" /> : (
          <div className="fv-rolagem">
            <table className="fv-tabela fv-responsiva">
              <thead><tr><th>Nome</th><th>WhatsApp</th><th>Empresas</th><th>Etiquetas</th><th /></tr></thead>
              <tbody>
                {list.data!.data.map((c) => (
                  <tr key={c.id}>
                    <td className="fv-cel-principal"><div className="fv-cel-nome"><strong>{c.name}</strong><small>{c.email ?? (c.cpf ? fmtCpf(c.cpf) : '')}</small></div></td>
                    <td data-rot="WhatsApp">{c.phones.map((p) => fmtPhone(p.e164)).join(', ') || '—'}</td>
                    <td data-rot="Empresas">{c.companies.map((l) => l.company.tradeName || l.company.legalName).join(', ') || '—'}</td>
                    <td data-rot="Etiquetas"><div className="at-etiquetas">{c.tags.map((t) => <TagChip key={t.id} tag={t} />)}</div></td>
                    <td><button className="fv-btn fv-peq" onClick={() => setView(c.id)}>Abrir <Icon name="seta" /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Pager page={page} total={list.data!.total} onPage={setPage} />
          </div>
        )}
      </section>
      {view ? <ContactView id={view} onClose={() => setView(null)} onEdit={(c) => { setView(null); setEdit(c); }} /> : null}
      {edit ? <ContactForm contact={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onSaved={(id) => { setEdit(null); qc.invalidateQueries({ queryKey: ['contacts'] }); setView(id); toast('Contato salvo.'); }} /> : null}
      {importing ? <ImportDialog onClose={() => setImporting(false)} /> : null}
    </>
  );
}

function ContactView({ id, onClose, onEdit }: { id: string; onClose: () => void; onEdit: (c: ContactRow) => void }) {
  const can = useCan();
  const qc = useQueryClient();
  const toast = useToast();
  const deps = useDepartments();
  const [confirm, setConfirm] = useState(false);
  const q = useQuery({ queryKey: ['contact', id], queryFn: () => get<ContactDetail>(`/contacts/${id}`) });
  const remove = useMutation({
    mutationFn: () => del(`/contacts/${id}`),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['contacts'] }); toast('Contato excluído (dados pessoais anonimizados).'); onClose(); },
    onError: (e) => toast(errorMessage(e), 'erro'),
  });
  const c = q.data;
  return (
    <Dialog open onClose={onClose} title={c?.name ?? 'Contato'} wide actions={c ? <>
      {can('contact.delete') ? <button className="fv-btn fv-perigo" onClick={() => setConfirm(true)}><Icon name="x-lixeira" />Excluir</button> : null}
      {can('contact.write') ? <button className="fv-btn fv-prim" onClick={() => onEdit(c)}><Icon name="x-editar" />Editar</button> : null}
    </> : null}>
      {q.isLoading ? <Loading /> : q.error ? <ErrorBox error={q.error} /> : c ? (
        <>
          <dl className="at-dl">
            <div><dt>WhatsApp</dt><dd>{c.phones.map((p) => fmtPhone(p.e164)).join(', ') || '—'}</dd></div>
            <div><dt>E-mail</dt><dd>{c.email ?? '—'}</dd></div>
            <div><dt>CPF</dt><dd>{c.cpf ? fmtCpf(c.cpf) : '—'}</dd></div>
            <div><dt>Etiquetas</dt><dd><div className="at-etiquetas">{c.tags.length ? c.tags.map((t) => <TagChip key={t.id} tag={t} />) : '—'}</div></dd></div>
            {c.notes ? <div><dt>Observações</dt><dd style={{ whiteSpace: 'pre-wrap' }}>{c.notes}</dd></div> : null}
          </dl>
          <h3 className="fv-sobre at-mt" style={{ marginTop: 18 }}>Empresas vinculadas</h3>
          {c.companies.length ? (
            <ul className="at-info-lista">
              {c.companies.map((l) => (
                <li key={l.companyId}><Link className="at-info-item" href={`/clientes?aba=empresas&empresa=${l.companyId}`}><strong>{l.company.tradeName || l.company.legalName}</strong><span>{fmtCnpj(l.company.cnpj)} · {l.role ?? 'Contato'} · {l.scopes.join(', ') || 'sem escopo'}</span>{l.verified ? <span className="fv-tag fv-ok"><Icon name="ok" />verificado</span> : <span className="fv-tag fv-alerta">não verificado</span>}</Link></li>
              ))}
            </ul>
          ) : <p className="fv-mudo">Nenhuma. Vincule pelo cadastro da empresa.</p>}
          <h3 className="fv-sobre" style={{ marginTop: 18 }}>Protocolos</h3>
          {c.tickets.length ? (
            <ul className="at-info-lista">
              {c.tickets.map((t) => (
                <li key={t.id}><Link className="at-info-item" href={`/atendimentos?t=${t.id}&v=all`}><strong>{t.protocol}</strong><span>{t.subject ?? deptName(deps.data, t.currentDepartmentId)} · {fmtDate(t.openedAt)}{t.assignee ? ` · ${t.assignee.displayName}` : ''}</span><StatusTag status={t.status} /></Link></li>
              ))}
            </ul>
          ) : <p className="fv-mudo">Nenhum protocolo visível para você.</p>}
        </>
      ) : null}
      <Confirm open={confirm} onClose={() => setConfirm(false)} onConfirm={() => remove.mutate()} busy={remove.isPending} danger confirmLabel="Excluir" title="Excluir contato"
        text="Nome, CPF, e-mail, telefones, observações e vínculos com empresas serão apagados (LGPD). Os protocolos e mensagens já trocados seguem o prazo de retenção configurado. Esta ação não pode ser desfeita." />
    </Dialog>
  );
}

function TagPicker({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const tags = useTags();
  return (
    <div className="at-etiquetas">
      {tags.data?.map((g) => {
        const on = value.includes(g.id);
        return <button type="button" key={g.id} className={`at-etiqueta at-etiqueta-btn${on ? ' at-on' : ''}`} style={{ ['--cor' as string]: g.color }} aria-pressed={on} onClick={() => onChange(on ? value.filter((x) => x !== g.id) : [...value, g.id])}>{g.name}</button>;
      })}
      {!tags.data?.length ? <span className="fv-mudo">Nenhuma etiqueta cadastrada.</span> : null}
    </div>
  );
}

function ContactForm({ contact, onClose, onSaved }: { contact: ContactRow | null; onClose: () => void; onSaved: (id: string) => void }) {
  const toast = useToast();
  const [f, setF] = useState({
    name: contact?.name ?? '', cpf: contact?.cpf ? fmtCpf(contact.cpf) : '', email: contact?.email ?? '', notes: contact?.notes ?? '',
    phones: contact?.phones.map((p) => fmtPhone(p.e164)).join('\n') ?? '', tagIds: contact?.tags.map((t) => t.id) ?? [], marketingOptIn: contact?.marketingOptIn ?? false,
  });
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const body = { ...f, cpf: f.cpf || null, email: f.email || null, notes: f.notes || null, phones: f.phones.split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean) };
    try {
      const r = contact ? await patch<{ id: string }>(`/contacts/${contact.id}`, body) : await post<{ id: string }>('/contacts', body);
      onSaved(r.id ?? contact!.id);
    } catch (err) {
      toast(errorMessage(err), 'erro');
      setBusy(false);
    }
  }
  return (
    <Dialog open onClose={onClose} title={contact ? 'Editar contato' : 'Novo contato'} wide>
      <form onSubmit={submit}>
        <div className="at-form-grade">
          <div className="fv-campo at-largo"><label htmlFor="c-n">Nome</label><input id="c-n" required minLength={2} maxLength={150} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
          <div className="fv-campo"><label htmlFor="c-p">WhatsApp (um por linha)</label><textarea id="c-p" rows={2} value={f.phones} onChange={(e) => setF({ ...f, phones: e.target.value })} placeholder="(11) 98888-7777" /><div className="fv-ajuda">O primeiro é o principal. DDD obrigatório; números estrangeiros com +código do país.</div></div>
          <div className="fv-campo"><label htmlFor="c-e">E-mail</label><input id="c-e" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></div>
          <div className="fv-campo"><label htmlFor="c-c">CPF</label><input id="c-c" value={f.cpf} onChange={(e) => setF({ ...f, cpf: e.target.value })} inputMode="numeric" /></div>
          <div className="fv-campo"><span className="fv-rotulo">Consentimento</span><label className="fv-check"><input type="checkbox" checked={f.marketingOptIn} onChange={(e) => setF({ ...f, marketingOptIn: e.target.checked })} />Aceita receber comunicados (opt-in)</label></div>
          <div className="fv-campo at-largo"><span className="fv-rotulo">Etiquetas</span><TagPicker value={f.tagIds} onChange={(v) => setF({ ...f, tagIds: v })} /></div>
          <div className="fv-campo at-largo"><label htmlFor="c-o">Observações internas</label><textarea id="c-o" rows={3} maxLength={5000} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></div>
        </div>
        <div className="fv-dialogo-acoes">
          <button type="button" className="fv-btn" onClick={onClose}>Cancelar</button>
          <button type="submit" className={`fv-btn fv-prim${busy ? ' fv-carregando' : ''}`} disabled={busy}>Salvar</button>
        </div>
      </form>
    </Dialog>
  );
}

function ImportDialog({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [res, setRes] = useState<{ created: number; updated: number; skipped: number; errors: string[] } | null>(null);
  const [busy, setBusy] = useState(false);
  async function send() {
    if (!file) return;
    setBusy(true);
    const fd = new FormData();
    fd.append('file', file);
    try {
      setRes(await api('/contacts/import', { method: 'POST', form: fd }));
      qc.invalidateQueries({ queryKey: ['contacts'] });
      qc.invalidateQueries({ queryKey: ['companies'] });
    } catch (e) {
      toast(errorMessage(e), 'erro');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog open onClose={onClose} title="Importar contatos (CSV)" actions={res ? <button className="fv-btn fv-prim" onClick={onClose}>Concluir</button> : <>
      <button className="fv-btn" onClick={onClose}>Cancelar</button>
      <button className={`fv-btn fv-prim${busy ? ' fv-carregando' : ''}`} disabled={!file || busy} onClick={send}>Importar</button>
    </>}>
      {res ? (
        <>
          <div className="fv-msg fv-ok"><Icon name="ok" /><span>{res.created} criados · {res.updated} atualizados · {res.skipped} ignorados</span></div>
          {res.errors.length ? <ul className="fv-mudo">{res.errors.slice(0, 20).map((e, i) => <li key={i}>{e}</li>)}</ul> : null}
        </>
      ) : (
        <>
          <p>Colunas aceitas (separador <code>;</code> ou <code>,</code>): <code>nome</code>, <code>telefone</code> (obrigatórias), <code>email</code>, <code>cpf</code>, <code>cnpj</code>, <code>razao_social</code>. Contatos com o mesmo telefone são atualizados.</p>
          <label className="fv-envio">
            <Icon name="upload" />
            <strong>{file ? file.name : 'Clique para escolher o arquivo'}</strong>
            <span className="fv-mudo">CSV até 5 MB</span>
            <input type="file" accept=".csv,text/csv" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </label>
        </>
      )}
    </Dialog>
  );
}

// ------------------------------------------------------------------ empresas
function Companies({ openId }: { openId: string | null }) {
  const can = useCan();
  const qc = useQueryClient();
  const toast = useToast();
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  const [page, setPage] = useState(1);
  const [view, setView] = useState<string | null>(openId);
  const [edit, setEdit] = useState<CompanyRow | 'new' | null>(null);
  useEffect(() => { const t = setTimeout(() => { setDebounced(q); setPage(1); }, 300); return () => clearTimeout(t); }, [q]);
  useEffect(() => setView(openId), [openId]);
  const list = useQuery({ queryKey: ['companies', debounced, page], queryFn: () => get<PageT<CompanyRow>>('/companies', { q: debounced || undefined, page }) });
  return (
    <>
      <div className="fv-ferramentas">
        <div className="fv-busca"><Icon name="busca" /><input className="fv-input" type="search" placeholder="Razão social, nome fantasia ou CNPJ" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar empresas" /></div>
        {can('contact.write') ? <button className="fv-btn fv-prim" style={{ marginLeft: 'auto' }} onClick={() => setEdit('new')}><Icon name="mais" />Nova empresa</button> : null}
      </div>
      <section className="fv-card fv-flush">
        {list.isLoading ? <Loading /> : list.error ? <ErrorBox error={list.error} /> : !list.data!.data.length ? <Empty icon="empresa" title="Nenhuma empresa encontrada" /> : (
          <div className="fv-rolagem">
            <table className="fv-tabela fv-responsiva">
              <thead><tr><th>Empresa</th><th>Regime</th><th className="fv-num">Contatos</th><th className="fv-num">Protocolos</th><th /></tr></thead>
              <tbody>
                {list.data!.data.map((c) => (
                  <tr key={c.id}>
                    <td className="fv-cel-principal"><div className="fv-cel-nome"><strong>{c.tradeName || c.legalName}</strong><small>{c.tradeName ? `${c.legalName} · ` : ''}{fmtCnpj(c.cnpj)}</small></div></td>
                    <td data-rot="Regime">{c.taxRegime ? TAX_REGIMES[c.taxRegime] : '—'}</td>
                    <td className="fv-num" data-rot="Contatos">{c._count?.contacts ?? 0}</td>
                    <td className="fv-num" data-rot="Protocolos">{c._count?.tickets ?? 0}</td>
                    <td><button className="fv-btn fv-peq" onClick={() => setView(c.id)}>Abrir <Icon name="seta" /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Pager page={page} total={list.data!.total} onPage={setPage} />
          </div>
        )}
      </section>
      {view ? <CompanyView id={view} onClose={() => setView(null)} onEdit={(c) => { setView(null); setEdit(c); }} /> : null}
      {edit ? <CompanyForm company={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onSaved={(id) => { setEdit(null); qc.invalidateQueries({ queryKey: ['companies'] }); setView(id); toast('Empresa salva.'); }} /> : null}
    </>
  );
}

function CompanyView({ id, onClose, onEdit }: { id: string; onClose: () => void; onEdit: (c: CompanyRow) => void }) {
  const can = useCan();
  const qc = useQueryClient();
  const toast = useToast();
  const deps = useDepartments();
  const users = useUsers();
  const [confirm, setConfirm] = useState(false);
  const [addQ, setAddQ] = useState('');
  const q = useQuery({ queryKey: ['company', id], queryFn: () => get<CompanyDetail>(`/companies/${id}`) });
  const search = useQuery({ queryKey: ['contacts', 'pick', addQ], queryFn: () => get<PageT<ContactRow>>('/contacts', { q: addQ }), enabled: addQ.trim().length >= 2 });
  const refresh = () => { qc.invalidateQueries({ queryKey: ['company', id] }); qc.invalidateQueries({ queryKey: ['companies'] }); qc.invalidateQueries({ queryKey: ['contacts'] }); };
  const saveLinks = useMutation({ mutationFn: (links: unknown[]) => put(`/companies/${id}/contacts`, links), onSuccess: refresh, onError: (e) => toast(errorMessage(e), 'erro') });
  const saveOwners = useMutation({ mutationFn: (o: unknown[]) => put(`/companies/${id}/owners`, o), onSuccess: () => { refresh(); toast('Responsáveis atualizados.'); }, onError: (e) => toast(errorMessage(e), 'erro') });
  const remove = useMutation({ mutationFn: () => del(`/companies/${id}`), onSuccess: () => { refresh(); onClose(); toast('Empresa excluída.'); }, onError: (e) => toast(errorMessage(e), 'erro') });
  const c = q.data;
  const links = c?.contacts.map((l) => ({ contactId: l.contactId, role: l.role, verified: l.verified, scopes: l.scopes })) ?? [];
  const write = can('contact.write');

  return (
    <Dialog open onClose={onClose} title={c ? c.tradeName || c.legalName : 'Empresa'} wide actions={c ? <>
      {can('contact.delete') ? <button className="fv-btn fv-perigo" onClick={() => setConfirm(true)}><Icon name="x-lixeira" />Excluir</button> : null}
      {write ? <button className="fv-btn fv-prim" onClick={() => onEdit(c)}><Icon name="x-editar" />Editar</button> : null}
    </> : null}>
      {q.isLoading ? <Loading /> : q.error ? <ErrorBox error={q.error} /> : c ? (
        <>
          <dl className="at-dl">
            <div><dt>Razão social</dt><dd>{c.legalName}</dd></div>
            <div><dt>CNPJ</dt><dd>{fmtCnpj(c.cnpj) || '—'}</dd></div>
            <div><dt>Regime</dt><dd>{c.taxRegime ? TAX_REGIMES[c.taxRegime] : '—'}</dd></div>
            <div><dt>Representante</dt><dd>{c.legalRepresentative ?? '—'}</dd></div>
            <div><dt>Contato</dt><dd>{[c.email, c.phone].filter(Boolean).join(' · ') || '—'}</dd></div>
            <div><dt>Departamento</dt><dd>{c.responsibleDepartmentId ? deptName(deps.data, c.responsibleDepartmentId) : '—'}</dd></div>
            <div><dt>Carteira</dt><dd>{users.data?.find((u) => u.id === c.portfolioOwnerId)?.displayName ?? '—'}</dd></div>
          </dl>

          <h3 className="fv-sobre" style={{ marginTop: 18 }}>Contatos autorizados</h3>
          <p className="fv-mudo at-mb">Somente contatos <strong>verificados</strong> devem receber documentos e dados fiscais da empresa. O escopo indica os assuntos que a pessoa pode tratar.</p>
          {c.contacts.length ? (
            <div className="fv-rolagem"><table className="fv-tabela">
              <thead><tr><th>Contato</th><th>Função</th><th>Escopo</th><th>Verificado</th><th /></tr></thead>
              <tbody>{c.contacts.map((l, i) => (
                <tr key={l.contactId}>
                  <td><div className="fv-cel-nome"><strong>{l.contact.name}</strong><small>{fmtPhone(l.contact.phones[0]?.e164)}</small></div></td>
                  <td>{write ? <input className="fv-input" defaultValue={l.role ?? ''} placeholder="Ex.: sócio, financeiro" onBlur={(e) => { if (e.target.value !== (l.role ?? '')) saveLinks.mutate(links.map((x, j) => (j === i ? { ...x, role: e.target.value || null } : x))); }} /> : l.role ?? '—'}</td>
                  <td><div className="at-etiquetas">{SCOPES.map((s) => {
                    const on = l.scopes.includes(s.k);
                    return <button key={s.k} type="button" disabled={!write} className={`at-etiqueta at-etiqueta-btn${on ? ' at-on' : ''}`} aria-pressed={on} onClick={() => saveLinks.mutate(links.map((x, j) => (j === i ? { ...x, scopes: on ? x.scopes.filter((k) => k !== s.k) : [...x.scopes, s.k] } : x)))}>{s.l}</button>;
                  })}</div></td>
                  <td><label className="fv-check"><input type="checkbox" disabled={!write} checked={l.verified} onChange={(e) => saveLinks.mutate(links.map((x, j) => (j === i ? { ...x, verified: e.target.checked } : x)))} />{l.verified ? 'Sim' : 'Não'}</label></td>
                  <td>{write ? <button className="fv-btn fv-peq fv-perigo" onClick={() => saveLinks.mutate(links.filter((_, j) => j !== i))} aria-label={`Desvincular ${l.contact.name}`}><Icon name="fechar" /></button> : null}</td>
                </tr>
              ))}</tbody>
            </table></div>
          ) : <p className="fv-mudo">Nenhum contato vinculado.</p>}
          {write ? (
            <div className="fv-campo at-mt">
              <label htmlFor="add-c">Vincular contato</label>
              <input id="add-c" placeholder="Busque por nome ou telefone" value={addQ} onChange={(e) => setAddQ(e.target.value)} />
              {search.data ? (
                <ul className="at-escolha at-mt">{search.data.data.filter((x) => !links.some((l) => l.contactId === x.id)).slice(0, 6).map((x) => (
                  <li key={x.id}><button type="button" onClick={() => { saveLinks.mutate([...links, { contactId: x.id, role: null, verified: false, scopes: [] }]); setAddQ(''); }}><span>{x.name}</span><small>{fmtPhone(x.phones[0]?.e164)}</small></button></li>
                ))}</ul>
              ) : null}
            </div>
          ) : null}

          <h3 className="fv-sobre" style={{ marginTop: 18 }}>Responsável fixo por departamento</h3>
          <p className="fv-mudo at-mb">Quando a empresa chama um departamento, o atendimento vai direto para o responsável (se estiver disponível).</p>
          <div className="at-form-grade">
            {deps.data?.filter((d) => d.active && !d.isDefault).map((d) => {
              const cur = c.owners.find((o) => o.departmentId === d.id)?.userId ?? '';
              return (
                <div className="fv-campo" key={d.id}>
                  <label htmlFor={`own-${d.id}`}>{d.name}</label>
                  <select id={`own-${d.id}`} value={cur} disabled={!write} onChange={(e) => {
                    const rest = c.owners.filter((o) => o.departmentId !== d.id);
                    saveOwners.mutate(e.target.value ? [...rest, { departmentId: d.id, userId: e.target.value }] : rest);
                  }}>
                    <option value="">Distribuição do departamento</option>
                    {d.members.filter((m) => m.user.active).map((m) => <option key={m.userId} value={m.userId}>{m.user.displayName}</option>)}
                  </select>
                </div>
              );
            })}
          </div>
        </>
      ) : null}
      <Confirm open={confirm} onClose={() => setConfirm(false)} onConfirm={() => remove.mutate()} busy={remove.isPending} danger confirmLabel="Excluir" title="Excluir empresa" text="A empresa deixa de aparecer nas buscas. Protocolos antigos continuam no histórico." />
    </Dialog>
  );
}

function CompanyForm({ company, onClose, onSaved }: { company: CompanyRow | null; onClose: () => void; onSaved: (id: string) => void }) {
  const toast = useToast();
  const deps = useDepartments();
  const users = useUsers();
  const [f, setF] = useState({
    cnpj: company?.cnpj ? fmtCnpj(company.cnpj) : '', legalName: company?.legalName ?? '', tradeName: company?.tradeName ?? '', taxRegime: company?.taxRegime ?? '',
    legalRepresentative: company?.legalRepresentative ?? '', email: company?.email ?? '', phone: company?.phone ?? '', responsibleDepartmentId: company?.responsibleDepartmentId ?? '',
    portfolioOwnerId: company?.portfolioOwnerId ?? '', notes: company?.notes ?? '', tagIds: company?.tags.map((t) => t.id) ?? [],
  });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const n = (v: string) => v || null;
    const body = { ...f, cnpj: n(f.cnpj), tradeName: n(f.tradeName), taxRegime: n(f.taxRegime), legalRepresentative: n(f.legalRepresentative), email: n(f.email), phone: n(f.phone), responsibleDepartmentId: n(f.responsibleDepartmentId), portfolioOwnerId: n(f.portfolioOwnerId), notes: n(f.notes) };
    try {
      const r = company ? await patch<{ id: string }>(`/companies/${company.id}`, body) : await post<{ id: string }>('/companies', body);
      onSaved(r.id ?? company!.id);
    } catch (err) {
      toast(errorMessage(err), 'erro');
      setBusy(false);
    }
  }
  return (
    <Dialog open onClose={onClose} title={company ? 'Editar empresa' : 'Nova empresa'} wide>
      <form onSubmit={submit}>
        <div className="at-form-grade">
          <div className="fv-campo"><label htmlFor="co-cnpj">CNPJ</label><input id="co-cnpj" value={f.cnpj} onChange={set('cnpj')} inputMode="numeric" /></div>
          <div className="fv-campo"><label htmlFor="co-reg">Regime tributário</label><select id="co-reg" value={f.taxRegime} onChange={set('taxRegime')}><option value="">—</option>{Object.entries(TAX_REGIMES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
          <div className="fv-campo"><label htmlFor="co-rs">Razão social</label><input id="co-rs" required minLength={2} value={f.legalName} onChange={set('legalName')} /></div>
          <div className="fv-campo"><label htmlFor="co-nf">Nome fantasia</label><input id="co-nf" value={f.tradeName} onChange={set('tradeName')} /></div>
          <div className="fv-campo"><label htmlFor="co-rep">Representante legal</label><input id="co-rep" value={f.legalRepresentative} onChange={set('legalRepresentative')} /></div>
          <div className="fv-campo"><label htmlFor="co-em">E-mail</label><input id="co-em" type="email" value={f.email} onChange={set('email')} /></div>
          <div className="fv-campo"><label htmlFor="co-ph">Telefone</label><input id="co-ph" value={f.phone} onChange={set('phone')} /></div>
          <div className="fv-campo"><label htmlFor="co-dep">Departamento responsável</label><select id="co-dep" value={f.responsibleDepartmentId} onChange={set('responsibleDepartmentId')}><option value="">—</option>{deps.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></div>
          <div className="fv-campo"><label htmlFor="co-own">Responsável pela carteira</label><select id="co-own" value={f.portfolioOwnerId} onChange={set('portfolioOwnerId')}><option value="">—</option>{users.data?.filter((u) => u.active).map((u) => <option key={u.id} value={u.id}>{u.displayName}</option>)}</select><div className="fv-ajuda">Usado na distribuição “Carteira do cliente”.</div></div>
          <div className="fv-campo at-largo"><span className="fv-rotulo">Etiquetas</span><TagPicker value={f.tagIds} onChange={(v) => setF({ ...f, tagIds: v })} /></div>
          <div className="fv-campo at-largo"><label htmlFor="co-no">Observações internas</label><textarea id="co-no" rows={3} value={f.notes} onChange={set('notes')} /></div>
        </div>
        <div className="fv-dialogo-acoes">
          <button type="button" className="fv-btn" onClick={onClose}>Cancelar</button>
          <button type="submit" className={`fv-btn fv-prim${busy ? ' fv-carregando' : ''}`} disabled={busy}>Salvar</button>
        </div>
      </form>
    </Dialog>
  );
}
