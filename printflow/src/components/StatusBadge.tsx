import { cls } from '../lib/format';

const tone = {
  green: 'bg-emerald-50 text-emerald-700 ring-emerald-600/15',
  yellow: 'bg-amber-50 text-amber-700 ring-amber-600/20',
  red: 'bg-rose-50 text-rose-700 ring-rose-600/15',
  blue: 'bg-royal-50 text-royal-700 ring-royal-600/15',
  purple: 'bg-grape-50 text-grape-700 ring-grape-600/15',
  orange: 'bg-tangerine-50 text-tangerine-600 ring-tangerine-600/20',
  pink: 'bg-magenta-50 text-magenta-600 ring-magenta-600/15',
  cyan: 'bg-cyan-50 text-cyan-700 ring-cyan-600/15',
  gray: 'bg-slate-100 text-slate-600 ring-slate-500/15',
};

const map: Record<string, keyof typeof tone> = {
  // financeiro
  Pago: 'green',
  Pendente: 'yellow',
  Atrasado: 'red',
  Cancelado: 'gray',
  Reembolsado: 'purple',
  // orçamento offset
  Rascunho: 'gray',
  Aprovado: 'green',
  Recusado: 'red',
  Convertido: 'purple',
  // comercial
  Orçamento: 'cyan',
  'Aguardando aprovação': 'purple',
  'Aguardando pagamento': 'yellow',
  'Pagamento em análise': 'orange',
  // produção
  'Aguardando arte': 'gray',
  'Arte recebida': 'cyan',
  'Arte em análise': 'pink',
  'Aprovado para produção': 'blue',
  'Em produção': 'orange',
  'Em acabamento': 'purple',
  'Pronto para retirada': 'cyan',
  Enviado: 'blue',
  Concluído: 'green',
  // artes
  'Aguardando análise': 'yellow',
  Aprovada: 'green',
  Reprovada: 'red',
  // genéricos
  Ativo: 'green',
  Inativo: 'gray',
  site: 'blue',
  whatsapp: 'green',
};

export function StatusBadge({ status, className }: { status: string; className?: string }) {
  const t = tone[map[status] ?? 'gray'];
  return (
    <span className={cls('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 ring-inset', t, className)}>
      <span className="h-1.5 w-1.5 rounded-full bg-current opacity-70" />
      {status}
    </span>
  );
}

export function ChannelBadge({ channel }: { channel: 'site' | 'whatsapp' }) {
  return (
    <span className={cls('inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-semibold', channel === 'site' ? 'bg-royal-50 text-royal-700' : 'bg-emerald-50 text-emerald-700')}>
      {channel === 'site' ? 'Site' : 'WhatsApp'}
    </span>
  );
}
