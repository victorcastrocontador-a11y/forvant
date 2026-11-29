import { useEffect, useState } from 'react';
import { Building2, Database, MessageCircle, Plug, RotateCcw, Save, Trash2, Plus } from 'lucide-react';
import { useStore } from '../../store/StoreContext';
import { Button, Card, CardHeader, ConfirmDialog, Field, IconButton, Input, PageHeader, Textarea } from '../../components/ui';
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
            <Field label="Saldo inicial do caixa (R$)"><Input type="number" value={s.openingBalance} onChange={(e) => setS({ ...s, openingBalance: Number(e.target.value) })} /></Field>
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
          <Button variant="danger" icon={RotateCcw} className="mt-4" onClick={() => setReset(true)}>Restaurar dados da demo</Button>
        </Card>
      </div>
      <ConfirmDialog open={reset} onClose={() => setReset(false)} title="Restaurar dados da demo?" message="Todas as alterações feitas nesta demonstração serão perdidas." confirmLabel="Restaurar" onConfirm={() => { api.resetDemo(); toast.success('Dados restaurados'); }} />
    </div>
  );
}
