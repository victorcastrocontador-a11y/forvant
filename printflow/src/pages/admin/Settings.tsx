import { useEffect, useState } from 'react';
import { Download, Upload, Building2, CalendarX, Database, Factory, MessageCircle, Plug, RotateCcw, Save, Trash2, Plus } from 'lucide-react';
import type { ProductionRule } from '../../types';
import { useStore } from '../../store/StoreContext';
import { Button, Card, CardHeader, ConfirmDialog, Field, IconButton, Input, PageHeader, Select, Textarea } from '../../components/ui';
import { fmtDate, money } from '../../lib/format';
import { useToast } from '../../components/Toast';

const integrations = [
  { name: 'WhatsApp Business Cloud API', d: 'Recebimento por webhook e envio de mensagens', where: 'src/pages/admin/WhatsApp.tsx · store.sendMessage' },
  { name: 'Gateway de pagamento (Pix / cartão)', d: 'Cobranças, QR Code e webhooks de confirmação', where: 'src/store/StoreContext.tsx · placeOrder' },
  { name: 'Armazenamento de arquivos', d: 'Upload de artes e comprovantes (S3/GCS)', where: 'src/pages/admin/Arts.tsx · ProductForm' },
  { name: 'Serviço de e-mail', d: 'Confirmação de pedido e avisos de produção', where: 'src/store/StoreContext.tsx' },
  { name: 'Autenticação', d: 'Login de clientes e equipe com RBAC', where: 'src/pages/store/Login.tsx · Users.tsx' },
  { name: 'Banco de dados / API', d: 'Persistência real substituindo o LocalStorage', where: 'src/store/StoreContext.tsx' },
];

export default function Settings() {
  const { db, api } = useStore();
  const toast = useToast();
  const [s, setS] = useState(db.settings);
  const [reset, setReset] = useState(false);
  useEffect(() => setS(db.settings), [db.settings]);
  const [newReply, setNewReply] = useState('');
  const size = (() => { try { return ((localStorage.getItem('printflow:db')?.length ?? 0) / 1024).toFixed(0); } catch { return '0'; } })();

  return (
    <div>
      <PageHeader title="Configurações" subtitle="Dados da empresa, atendimento e dados da demonstração." crumbs={[{ label: 'Configurações' }]} actions={<Button icon={Save} onClick={() => { api.updateSettings(s); toast.success('Configurações salvas'); }}>Salvar</Button>} />
      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader title="Empresa" icon={Building2} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Nome fantasia" className="sm:col-span-2"><Input value={s.companyName} onChange={(e) => setS({ ...s, companyName: e.target.value })} /></Field>
            <Field label="Telefone"><Input value={s.phone} onChange={(e) => setS({ ...s, phone: e.target.value })} /></Field>
            <Field label="WhatsApp"><Input value={s.whatsapp} onChange={(e) => setS({ ...s, whatsapp: e.target.value })} /></Field>
            <Field label="E-mail"><Input value={s.email} onChange={(e) => setS({ ...s, email: e.target.value })} /></Field>
            <Field label="Chave Pix"><Input value={s.pixKey} onChange={(e) => setS({ ...s, pixKey: e.target.value })} /></Field>
            <Field label="Endereço" className="sm:col-span-2"><Input value={s.address} onChange={(e) => setS({ ...s, address: e.target.value })} /></Field>
            <Field label="Saldo do caixa no início da demo" hint="Calculado pela contabilidade (Caixa + Bancos)"><Input value={money(s.openingBalance)} disabled /></Field>
          </div>
        </Card>
        <Card>
          <CardHeader title="Produção, pagamentos e prazos" icon={Factory} iconClass="bg-tangerine-50 text-tangerine-500" />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Regra para iniciar a produção" className="sm:col-span-2" hint="Aplicada automaticamente ao confirmar pagamento ou aprovar a arte.">
              <Select value={s.productionRule} onChange={(e) => setS({ ...s, productionRule: e.target.value as ProductionRule })}>
                <option value="pagamento">Pagamento confirmado</option>
                <option value="aprovacao">Aprovação da arte</option>
                <option value="ambos">Pagamento confirmado + arte aprovada</option>
              </Select>
            </Field>
            <Field label="Taxa do cartão (%)" hint="Registrada separadamente em cada recebimento"><Input type="number" step="0.01" value={s.cardFeePct} onChange={(e) => setS({ ...s, cardFeePct: Number(e.target.value) })} /></Field>
            <Field label="Parcelas máximas no cartão"><Input type="number" min={1} max={12} value={s.maxInstallments} onChange={(e) => setS({ ...s, maxInstallments: Math.max(1, Math.min(12, Number(e.target.value))) })} /></Field>
            <Field label="Centros de custo" className="sm:col-span-2" hint="Separados por vírgula"><Input value={s.costCenters.join(', ')} onChange={(e) => setS({ ...s, costCenters: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) })} /></Field>
          </div>
          <div className="mt-5">
            <p className="mb-2 flex items-center gap-2 text-sm font-bold"><CalendarX className="h-4 w-4 text-rose-500" /> Datas indisponíveis (feriados, recesso)</p>
            <div className="flex flex-wrap gap-2">
              {[...s.blockedDates].sort().map((d) => (
                <span key={d} className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-3 py-1 text-xs font-semibold text-rose-700">
                  {fmtDate(d)}
                  <button onClick={() => setS({ ...s, blockedDates: s.blockedDates.filter((x) => x !== d) })} aria-label={`Remover ${fmtDate(d)}`}>×</button>
                </span>
              ))}
            </div>
            <input type="date" aria-label="Adicionar data bloqueada" className="mt-2 h-10 rounded-xl border border-slate-200 px-3 text-sm" onChange={(e) => { const v = e.target.value; if (v && !s.blockedDates.includes(v)) setS({ ...s, blockedDates: [...s.blockedDates, v] }); e.target.value = ''; }} />
            <p className="mt-1 text-xs text-ink-muted">Os prazos de produção pulam fins de semana e estas datas.</p>
          </div>
        </Card>
        <Card>
          <CardHeader title="Respostas rápidas do WhatsApp" icon={MessageCircle} iconClass="bg-emerald-50 text-emerald-600" />
          <ul className="space-y-2">
            {s.quickReplies.map((r, i) => (
              <li key={i} className="flex gap-2">
                <Textarea value={r} className="min-h-[44px]" onChange={(e) => setS({ ...s, quickReplies: s.quickReplies.map((x, j) => (j === i ? e.target.value : x)) })} />
                <IconButton icon={Trash2} label="Remover" onClick={() => setS({ ...s, quickReplies: s.quickReplies.filter((_, j) => j !== i) })} />
              </li>
            ))}
          </ul>
          <div className="mt-3 flex gap-2">
            <Input value={newReply} onChange={(e) => setNewReply(e.target.value)} placeholder="Nova resposta rápida" />
            <Button variant="secondary" icon={Plus} onClick={() => { if (newReply.trim()) { setS({ ...s, quickReplies: [...s.quickReplies, newReply.trim()] }); setNewReply(''); } }}>Adicionar</Button>
          </div>
        </Card>
        <Card>
          <CardHeader title="Integrações (simuladas)" subtitle="Pontos onde o backend real será conectado" icon={Plug} iconClass="bg-grape-50 text-grape-600" />
          <ul className="divide-y divide-slate-100">
            {integrations.map((i) => (
              <li key={i.name} className="flex items-start justify-between gap-3 py-3">
                <div><p className="text-sm font-semibold">{i.name}</p><p className="text-xs text-ink-soft">{i.d}</p><p className="mt-0.5 font-mono text-[10px] text-ink-muted">{i.where}</p></div>
                <span className="shrink-0 rounded-full bg-sun-100 px-2 py-0.5 text-[10px] font-bold text-amber-700">MOCK</span>
              </li>
            ))}
          </ul>
        </Card>
        <Card>
          <CardHeader title="Dados da demonstração" icon={Database} iconClass="bg-sun-100 text-amber-600" />
          <p className="text-sm text-ink-soft">Todas as alterações ficam salvas no <b>LocalStorage</b> deste navegador (~{size} KB). Restaurar apaga pedidos, lançamentos e edições e recarrega os dados fictícios originais.</p>
          <ul className="mt-3 grid grid-cols-2 gap-2 text-xs text-ink-soft">
            <li>Produtos: <b>{db.products.length}</b></li><li>Pedidos: <b>{db.orders.length}</b></li>
            <li>Clientes: <b>{db.customers.length}</b></li><li>Conversas: <b>{db.conversations.length}</b></li>
            <li>A receber: <b>{db.receivables.length}</b></li><li>A pagar: <b>{db.payables.length}</b></li>
            <li>Artes: <b>{db.arts.length}</b></li><li>Lançamentos de caixa: <b>{db.ledger.length}</b></li>
          </ul>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button variant="outline" icon={Download} onClick={() => { const json = api.exportBackup(); const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' })); a.download = `printflow-backup-${new Date().toISOString().slice(0, 10)}.json`; a.click(); toast.success('Backup gerado', 'Guarde antes de testes destrutivos.'); }}>Exportar backup</Button>
            <label className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold hover:bg-slate-50">
              <Upload className="h-4 w-4" /> Restaurar backup
              <input type="file" accept="application/json" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (!f) return; const r = new FileReader(); r.onload = () => { try { api.importBackup(String(r.result)); toast.success('Backup restaurado'); } catch (err) { toast.error('Backup inválido', (err as Error).message); } }; r.readAsText(f); }} />
            </label>
            <Button variant="danger" icon={RotateCcw} onClick={() => setReset(true)}>Restaurar dados da demo</Button>
          </div>
        </Card>
      </div>
      <ConfirmDialog open={reset} onClose={() => setReset(false)} title="Restaurar dados da demo?" message="Todas as alterações feitas nesta demonstração serão perdidas." confirmLabel="Restaurar" onConfirm={() => { api.resetDemo(); toast.success('Dados restaurados'); }} />
    </div>
  );
}
