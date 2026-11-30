import { useMemo, useState } from 'react';
import { Download, Search, ShieldCheck } from 'lucide-react';
import { useStore } from '../../../store/StoreContext';
import { Button, Card, EmptyState, Input, PageHeader, Select, Table } from '../../../components/ui';
import { DateRange, Pager, usePaged } from '../../../components/admin/AccountingUi';
import { useToast } from '../../../components/Toast';
import { downloadCsv } from '../../../lib/csv';
import { addDays, fmtDateTime, isoDate, today } from '../../../lib/format';

export default function Audit() {
  const { db, api } = useStore();
  const toast = useToast();
  const [module, setModule] = useState('');
  const [user, setUser] = useState('');
  const [q, setQ] = useState('');
  const [from, setFrom] = useState(isoDate(addDays(today(), -60)));
  const [to, setTo] = useState(isoDate(today()));
  const modules = [...new Set(db.audit.map((a) => a.module))].sort();
  const users = [...new Set(db.audit.map((a) => a.user))].sort();
  const list = useMemo(() => {
    const t = q.toLowerCase();
    return db.audit.filter((a) => (!module || a.module === module) && (!user || a.user === user) && (!t || `${a.action} ${a.detail}`.toLowerCase().includes(t)) && isoDate(new Date(a.at)) >= from && isoDate(new Date(a.at)) <= to);
  }, [db.audit, module, user, q, from, to]);
  const paged = usePaged(list, 20);

  return (
    <div>
      <PageHeader
        title="Logs de auditoria"
        subtitle="Quem fez o quê e quando: pedidos, financeiro, contabilidade, preços, artes e acessos."
        crumbs={[{ label: 'Sistema' }, { label: 'Auditoria' }]}
        actions={<Button variant="outline" icon={Download} onClick={() => { downloadCsv('auditoria.csv', [['Data/hora', 'Usuário', 'Módulo', 'Ação', 'Detalhe'], ...list.map((a) => [fmtDateTime(a.at), a.user, a.module, a.action, a.detail])]); api.logExport(`Log de auditoria (${list.length} registros)`); toast.success('Log exportado'); }}>Exportar</Button>}
      />
      <Card>
        <div className="mb-4 grid gap-2 md:grid-cols-2 2xl:grid-cols-[auto_200px_240px_minmax(0,1fr)]">
          <DateRange from={from} to={to} onFrom={setFrom} onTo={setTo} />
          <Select value={module} onChange={(e) => setModule(e.target.value)} aria-label="Módulo"><option value="">Todos os módulos</option>{modules.map((m) => <option key={m}>{m}</option>)}</Select>
          <Select value={user} onChange={(e) => setUser(e.target.value)} aria-label="Usuário"><option value="">Todos os usuários</option>{users.map((m) => <option key={m}>{m}</option>)}</Select>
          <label className="relative"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" /><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar ação ou detalhe" className="pl-9" /></label>
        </div>
        <Table head={<><th>Data/hora</th><th>Usuário</th><th>Módulo</th><th>Ação</th><th>Detalhe</th></>} empty={!list.length && <EmptyState icon={ShieldCheck} title="Nenhum registro no filtro" />}>
          {paged.slice.map((a) => (
            <tr key={a.id}>
              <td className="whitespace-nowrap text-ink-soft">{fmtDateTime(a.at)}</td>
              <td className="whitespace-nowrap">{a.user}</td>
              <td><span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs">{a.module}</span></td>
              <td className="font-semibold">{a.action}</td>
              <td className="max-w-[420px] text-ink-soft">{a.detail}</td>
            </tr>
          ))}
        </Table>
        <Pager {...paged} />
        <p className="mt-3 text-[11px] text-ink-muted">Registros não editáveis. TODO(banco de dados): gravar em tabela append-only com retenção e backup próprios.</p>
      </Card>
    </div>
  );
}
