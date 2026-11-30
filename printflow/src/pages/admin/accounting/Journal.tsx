import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Copy, Download, FileText, Lock, Paperclip, Plus, RotateCcw, Search, Trash2, Undo2 } from 'lucide-react';
import type { EntryOriginType, EntryStatus, JournalEntry, JournalLine } from '../../../types';
import { attempt, useStore } from '../../../store/StoreContext';
import { Button, Card, EmptyState, Field, IconButton, Input, Modal, PageHeader, Select, Textarea, Tooltip } from '../../../components/ui';
import { AccountSelect, accountLabel, DateRange, Pager, usePaged } from '../../../components/admin/AccountingUi';
import { useToast } from '../../../components/Toast';
import { isLocked, ORIGIN_LABEL, round2, validateLines } from '../../../lib/accounting';
import { downloadCsv, num } from '../../../lib/csv';
import { addDays, cls, fmtDate, fmtDateTime, isoDate, money, today } from '../../../lib/format';

const statusStyle: Record<EntryStatus, string> = {
  contabilizado: 'bg-emerald-50 text-emerald-700',
  rascunho: 'bg-amber-50 text-amber-700',
  estornado: 'bg-slate-100 text-slate-500 line-through',
};

interface Draft {
  competence: string;
  history: string;
  document: string;
  attachment?: string;
  lines: JournalLine[];
}

const emptyLine = (): JournalLine => ({ account: '', debit: 0, credit: 0 });

export default function Journal() {
  const { db, api } = useStore();
  const toast = useToast();
  const [from, setFrom] = useState(isoDate(addDays(today(), -60)));
  const [to, setTo] = useState(isoDate(today()));
  const [account, setAccount] = useState('');
  const [origin, setOrigin] = useState<'' | EntryOriginType>('');
  const [status, setStatus] = useState<'' | EntryStatus>('');
  const [cc, setCc] = useState('');
  const [q, setQ] = useState('');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [rev, setRev] = useState<JournalEntry | null>(null);
  const [reason, setReason] = useState('');

  const list = useMemo(() => {
    const t = q.toLowerCase();
    return db.journal
      .filter((e) => e.competence >= from && e.competence <= to)
      .filter((e) => !account || e.lines.some((l) => l.account === account || l.account.startsWith(account + '.')))
      .filter((e) => !origin || e.origin.type === origin)
      .filter((e) => !status || e.status === status)
      .filter((e) => !cc || e.lines.some((l) => l.costCenter === cc))
      .filter((e) => !t || `${e.number} ${e.history} ${e.document ?? ''} ${e.origin.label}`.toLowerCase().includes(t))
      .sort((a, b) => b.competence.localeCompare(a.competence) || b.number - a.number);
  }, [db.journal, from, to, account, origin, status, cc, q]);
  const paged = usePaged(list, 12);

  const totals = draft ? { d: round2(draft.lines.reduce((a, l) => a + (l.debit || 0), 0)), c: round2(draft.lines.reduce((a, l) => a + (l.credit || 0), 0)) } : { d: 0, c: 0 };
  const errors = draft ? validateLines(db, draft.lines, true) : [];

  const openNew = () => setDraft({ competence: isoDate(today()), history: '', document: '', lines: [emptyLine(), emptyLine()] });
  const duplicate = (e: JournalEntry) => setDraft({ competence: isoDate(today()), history: `${e.history} (cópia)`, document: e.document ?? '', lines: e.lines.map((l) => ({ ...l })) });

  const save = (asDraft: boolean) => {
    if (!draft) return;
    if (draft.history.trim().length < 5) return toast.error('Informe o histórico do lançamento');
    if (!asDraft && errors.length) return toast.error('Lançamento inválido', errors[0]);
    if (asDraft && totals.d === 0 && totals.c === 0) return toast.error('Preencha ao menos um valor');
    const ok = attempt(() => api.postManualEntry({ ...draft, lines: draft.lines.filter((l) => l.account && (l.debit || l.credit)) }, asDraft), (m) => toast.error('Não foi possível lançar', m));
    if (ok) {
      toast.success(asDraft ? 'Rascunho salvo' : 'Lançamento contabilizado');
      setDraft(null);
    }
  };

  const setLine = (i: number, patch: Partial<JournalLine>) => draft && setDraft({ ...draft, lines: draft.lines.map((l, j) => (j === i ? { ...l, ...patch } : l)) });

  const exportCsv = () => {
    const rows: (string | number)[][] = [['Nº', 'Competência', 'Registro', 'Conta', 'Débito', 'Crédito', 'Histórico', 'Documento', 'Origem', 'Centro de custo', 'Status', 'Usuário']];
    [...list].reverse().forEach((e) => e.lines.forEach((l) => rows.push([e.number, fmtDate(e.competence), fmtDateTime(e.createdAt), accountLabel(db.accounts, l.account), num(l.debit), num(l.credit), e.history, e.document ?? '', ORIGIN_LABEL[e.origin.type], l.costCenter ?? '', e.status, e.user])));
    downloadCsv(`livro-diario-${from}-a-${to}.csv`, rows);
    api.logExport(`Livro diário ${from} a ${to} (${list.length} lançamentos)`);
    toast.success('Livro diário exportado', `${list.length} lançamentos.`);
  };

  return (
    <div>
      <PageHeader
        title="Lançamentos contábeis"
        subtitle="Livro diário em partidas dobradas: automáticos (pedidos, financeiro, patrimônio) e manuais."
        crumbs={[{ label: 'Contabilidade' }, { label: 'Lançamentos' }]}
        actions={
          <>
            <Button variant="outline" icon={Download} onClick={exportCsv}>Exportar diário</Button>
            <Button icon={Plus} onClick={openNew}>Novo lançamento</Button>
          </>
        }
      />
      <Card>
        <div className="mb-4 grid gap-2 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-[auto_260px_160px_150px_150px_minmax(0,1fr)]">
          <DateRange from={from} to={to} onFrom={setFrom} onTo={setTo} />
          <AccountSelect value={account} onChange={setAccount} analyticOnly={false} placeholder="Todas as contas" />
          <Select value={origin} onChange={(e) => setOrigin(e.target.value as EntryOriginType)} aria-label="Origem">
            <option value="">Todas as origens</option>
            {Object.entries(ORIGIN_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
          <Select value={status} onChange={(e) => setStatus(e.target.value as EntryStatus)} aria-label="Status">
            <option value="">Todos os status</option>
            <option value="contabilizado">Contabilizado</option>
            <option value="rascunho">Rascunho</option>
            <option value="estornado">Estornado</option>
          </Select>
          <Select value={cc} onChange={(e) => setCc(e.target.value)} aria-label="Centro de custo">
            <option value="">Todos os centros</option>
            {db.settings.costCenters.map((c) => <option key={c}>{c}</option>)}
          </Select>
          <label className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nº, histórico ou documento" className="pl-9" />
          </label>
        </div>

        {paged.slice.length ? (
          <div className="space-y-3">
            {paged.slice.map((e) => {
              const locked = isLocked(db, e.competence);
              const tot = round2(e.lines.reduce((a, l) => a + l.debit, 0));
              return (
                <div key={e.id} className={cls('rounded-2xl border p-4', e.status === 'estornado' ? 'border-slate-100 bg-slate-50/60' : 'border-slate-100')}>
                  <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
                    <span className="font-mono text-sm font-extrabold text-royal-700">Nº {e.number}</span>
                    <div className="min-w-0 flex-1">
                      <p className={cls('font-semibold', e.status === 'estornado' && 'text-ink-muted')}>{e.history}</p>
                      <p className="text-xs text-ink-muted">
                        Competência {fmtDate(e.competence)} · registrado {fmtDateTime(e.createdAt)} · {e.user}
                        {e.document && ` · Doc.: ${e.document}`}
                      </p>
                    </div>
                    <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-ink-soft">{ORIGIN_LABEL[e.origin.type]}: {e.origin.label}</span>
                    <span className={cls('rounded-md px-2 py-0.5 text-[11px] font-semibold capitalize', statusStyle[e.status])}>{e.status}</span>
                    {locked && <Tooltip label="Período fechado"><Lock className="h-4 w-4 text-ink-muted" /></Tooltip>}
                  </div>
                  <div className="-mx-4 mt-3 overflow-x-auto">
                    <table className="w-full min-w-[560px] text-sm">
                      <tbody>
                        {e.lines.map((l, i) => (
                          <tr key={i} className="[&>td]:px-4 [&>td]:py-1">
                            <td className="w-8 text-xs font-bold text-ink-muted">{l.debit ? 'D' : 'C'}</td>
                            <td className={l.credit ? 'pl-8' : ''}>
                              <Link to={`/admin/razao?conta=${l.account}`} className="hover:text-royal-600 hover:underline">{accountLabel(db.accounts, l.account)}</Link>
                              {l.costCenter && <span className="ml-2 text-[11px] text-ink-muted">CC: {l.costCenter}</span>}
                            </td>
                            <td className="w-32 text-right tabular-nums">{l.debit ? money(l.debit) : ''}</td>
                            <td className="w-32 text-right tabular-nums">{l.credit ? money(l.credit) : ''}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-dashed border-slate-200 pt-2">
                    <span className="text-xs text-ink-muted">
                      Total {money(tot)}
                      {e.attachment && <span className="ml-2 inline-flex items-center gap-1"><Paperclip className="h-3 w-3" />{e.attachment}</span>}
                      {e.reversedBy && <span className="ml-2">· estornado pelo nº {db.journal.find((x) => x.id === e.reversedBy)?.number}</span>}
                      {e.reversalOf && <span className="ml-2">· estorna o nº {db.journal.find((x) => x.id === e.reversalOf)?.number}</span>}
                    </span>
                    <div className="flex gap-1">
                      {e.status === 'rascunho' && (
                        <>
                          <Button size="sm" variant="success" icon={Check} onClick={() => attempt(() => api.postDraft(e.id), (m) => toast.error('Erro', m)) && toast.success('Rascunho contabilizado')}>Contabilizar</Button>
                          <IconButton icon={Trash2} label="Descartar rascunho" onClick={() => { api.discardDraft(e.id); toast.info('Rascunho descartado'); }} />
                        </>
                      )}
                      <IconButton icon={Copy} label="Duplicar (lançamento recorrente)" onClick={() => duplicate(e)} />
                      {e.status === 'contabilizado' && e.origin.type !== 'closing' && <IconButton icon={Undo2} label="Estornar" onClick={() => { setReason(''); setRev(e); }} />}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <EmptyState icon={FileText} title="Nenhum lançamento no filtro" description="Ajuste o período ou os filtros." />
        )}
        <Pager {...paged} />
      </Card>

      <Modal
        open={!!draft}
        onClose={() => setDraft(null)}
        size="lg"
        title="Novo lançamento contábil"
        subtitle="Partidas dobradas: a soma dos débitos precisa ser igual à dos créditos."
        footer={
          <>
            <Button variant="outline" onClick={() => setDraft(null)}>Cancelar</Button>
            <Button variant="secondary" onClick={() => save(true)}>Salvar rascunho</Button>
            <Button onClick={() => save(false)} disabled={errors.length > 0}>Contabilizar</Button>
          </>
        }
      >
        {draft && (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Competência" required hint={isLocked(db, draft.competence) ? 'Período fechado — escolha outra data' : undefined}>
                <Input type="date" value={draft.competence} onChange={(e) => setDraft({ ...draft, competence: e.target.value })} invalid={isLocked(db, draft.competence)} />
              </Field>
              <Field label="Documento de origem"><Input value={draft.document} onChange={(e) => setDraft({ ...draft, document: e.target.value })} placeholder="NF, recibo, contrato…" /></Field>
              <Field label="Comprovante">
                <label className="flex h-10 cursor-pointer items-center gap-2 truncate rounded-xl border border-dashed border-slate-300 px-3 text-sm text-ink-soft hover:border-royal-300">
                  <Paperclip className="h-4 w-4 shrink-0" /> <span className="truncate">{draft.attachment ?? 'Anexar (simulado)'}</span>
                  <input type="file" className="sr-only" onChange={(e) => setDraft({ ...draft, attachment: e.target.files?.[0]?.name })} />
                </label>
              </Field>
              <Field label="Histórico" required className="sm:col-span-3"><Textarea className="min-h-[60px]" value={draft.history} onChange={(e) => setDraft({ ...draft, history: e.target.value })} placeholder="Ex.: Aporte de capital do sócio em conta corrente" /></Field>
            </div>
            <div className="space-y-2">
              <div className="hidden grid-cols-[minmax(0,1fr)_120px_120px_140px_36px] gap-2 text-[11px] font-semibold uppercase text-ink-muted sm:grid">
                <span>Conta</span><span>Débito</span><span>Crédito</span><span>Centro de custo</span><span />
              </div>
              {draft.lines.map((l, i) => (
                <div key={i} className="grid grid-cols-2 gap-2 rounded-xl bg-slate-50 p-2 sm:grid-cols-[minmax(0,1fr)_120px_120px_140px_36px] sm:bg-transparent sm:p-0">
                  <div className="col-span-2 sm:col-span-1"><AccountSelect value={l.account} onChange={(v) => setLine(i, { account: v })} manualOnly /></div>
                  <Input type="number" step="0.01" min={0} placeholder="Débito" value={l.debit || ''} onChange={(e) => setLine(i, { debit: Number(e.target.value), credit: 0 })} aria-label="Débito" />
                  <Input type="number" step="0.01" min={0} placeholder="Crédito" value={l.credit || ''} onChange={(e) => setLine(i, { credit: Number(e.target.value), debit: 0 })} aria-label="Crédito" />
                  <Select value={l.costCenter ?? ''} onChange={(e) => setLine(i, { costCenter: e.target.value || undefined })} aria-label="Centro de custo">
                    <option value="">—</option>
                    {db.settings.costCenters.map((c) => <option key={c}>{c}</option>)}
                  </Select>
                  <IconButton icon={Trash2} label="Remover linha" onClick={() => draft.lines.length > 2 && setDraft({ ...draft, lines: draft.lines.filter((_, j) => j !== i) })} />
                </div>
              ))}
              <Button size="sm" variant="ghost" icon={Plus} onClick={() => setDraft({ ...draft, lines: [...draft.lines, emptyLine()] })}>Adicionar linha</Button>
            </div>
            <div className={cls('flex flex-wrap items-center justify-between gap-2 rounded-xl p-3 text-sm', Math.abs(totals.d - totals.c) < 0.005 && totals.d > 0 ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-700')}>
              <span>Débitos <b>{money(totals.d)}</b> · Créditos <b>{money(totals.c)}</b> · Diferença <b>{money(round2(totals.d - totals.c))}</b></span>
              <span className="text-xs">{errors[0] ?? 'Lançamento equilibrado ✓'}</span>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={!!rev}
        onClose={() => setRev(null)}
        size="sm"
        title={`Estornar lançamento nº ${rev?.number}`}
        subtitle="O original é mantido e marcado como estornado; um lançamento inverso é criado."
        footer={
          <>
            <Button variant="outline" onClick={() => setRev(null)}>Voltar</Button>
            <Button variant="danger" icon={RotateCcw} onClick={() => rev && attempt(() => api.reverseEntry(rev.id, reason), (m) => toast.error('Não foi possível estornar', m)) && (toast.success('Lançamento estornado'), setRev(null))}>Estornar</Button>
          </>
        }
      >
        <Field label="Motivo do estorno" required hint="Fica registrado no histórico e no log de auditoria.">
          <Textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ex.: conta de despesa incorreta" />
        </Field>
      </Modal>
    </div>
  );
}
