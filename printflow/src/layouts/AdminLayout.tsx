import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowDownCircle,
  ArrowUpCircle,
  BarChart3,
  Bell,
  Calculator,
  ChevronDown,
  ClipboardList,
  Factory,
  FileText,
  Image,
  LayoutDashboard,
  Lock,
  Menu,
  MessageCircle,
  Package,
  Settings,
  ShoppingBag,
  Store,
  TrendingUp,
  UserCog,
  Users,
  Wallet,
  X,
  Search,
  BookOpen,
  BookText,
  Landmark,
  LineChart,
  ListChecks,
  Network,
  Scale,
  ShieldCheck,
  Contact,
  Warehouse,
  LogOut,
  FileSpreadsheet,
  FileLock2,
  PieChart,
  type LucideIcon,
  FileStack,
  SlidersHorizontal,
} from 'lucide-react';
import { Logo } from '../components/ProductArt';
import { Avatar, EmptyState, IconButton, PageSkeleton } from '../components/ui';
import { canAccess, effectiveStatus, ROLE_LABEL, useCurrentUser, useStore } from '../store/StoreContext';
import { useSimulatedLoading } from '../hooks/useSimulatedLoading';
import { cls, relativeTime } from '../lib/format';
import { isLate } from '../lib/production';

interface MenuItem {
  key: string;
  to: string;
  label: string;
  icon: LucideIcon;
  badge?: number;
}

export function useAdminMenu() {
  const { db } = useStore();
  const unread = db.conversations.reduce((a, c) => a + c.unread, 0);
  const offsetOpen = db.offsetQuotes.filter((q) => q.status === 'Aprovado' || q.status === 'Enviado').length;
  const pendingArts = db.arts.filter((a) => a.status === 'Aguardando análise').length;
  const quotes = db.orders.filter((o) => o.commercialStatus === 'Orçamento' || o.commercialStatus === 'Aguardando aprovação').length;
  const lateRec = db.receivables.filter((r) => effectiveStatus(r) === 'Atrasado').length;
  // Meses já terminados que ainda estão abertos (a fechar)
  const now = new Date();
  const current = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const lateOps = db.productionOrders.filter((o) => !o.simulated && isLate(o)).length;
  const payrollPending = db.payrollImports.filter((x) => ['Aguardando aprovação', 'Importado'].includes(x.status)).length;
  const pendingClose = Array.from({ length: 12 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - 1 - i, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  }).filter((m) => m < current && db.periods[m]?.status !== 'fechado' && !db.yearCloses.some((y) => !y.reversed && String(y.year) === m.slice(0, 4))).length;
  const sections: { title: string; items: MenuItem[] }[] = [
    {
      title: 'Operação',
      items: [
        { key: 'dashboard', to: '/admin', label: 'Dashboard', icon: LayoutDashboard },
        { key: 'pedidos', to: '/admin/pedidos', label: 'Pedidos', icon: ShoppingBag },
        { key: 'orcamentos', to: '/admin/orcamentos', label: 'Orçamentos', icon: FileText, badge: quotes },
        { key: 'whatsapp', to: '/admin/whatsapp', label: 'WhatsApp', icon: MessageCircle, badge: unread },
        { key: 'orcamentos-offset', to: '/admin/orcamentos-offset', label: 'Orçamentos Offset', icon: FileStack, badge: offsetOpen },
        { key: 'clientes', to: '/admin/clientes', label: 'Clientes', icon: Users },
        { key: 'produtos', to: '/admin/produtos', label: 'Produtos', icon: Package },
        { key: 'precos', to: '/admin/precos', label: 'Regras de preço', icon: Calculator },
        { key: 'artes', to: '/admin/artes', label: 'Artes enviadas', icon: Image, badge: pendingArts },
        { key: 'producao', to: '/admin/producao', label: 'Produção', icon: Factory },
        { key: 'ops', to: '/admin/ops', label: 'Ordens de produção', icon: ClipboardList, badge: lateOps },
        { key: 'estoque', to: '/admin/estoque', label: 'Estoque e máquinas', icon: Warehouse },
        { key: 'parametros-offset', to: '/admin/parametros-offset', label: 'Parâmetros do Offset', icon: SlidersHorizontal },
      ],
    },
    {
      title: 'Financeiro',
      items: [
        { key: 'financeiro', to: '/admin/financeiro', label: 'Financeiro', icon: Wallet },
        { key: 'contas-a-pagar', to: '/admin/contas-a-pagar', label: 'Contas a pagar', icon: ArrowUpCircle },
        { key: 'contas-a-receber', to: '/admin/contas-a-receber', label: 'Contas a receber', icon: ArrowDownCircle, badge: lateRec },
        { key: 'fluxo-de-caixa', to: '/admin/fluxo-de-caixa', label: 'Fluxo de caixa', icon: TrendingUp },
        { key: 'relatorios', to: '/admin/relatorios', label: 'Relatórios', icon: BarChart3 },
      ],
    },
    {
      title: 'Contabilidade',
      items: [
        { key: 'lancamentos', to: '/admin/lancamentos', label: 'Lançamentos', icon: BookOpen },
        { key: 'razao', to: '/admin/razao', label: 'Razão', icon: BookText },
        { key: 'balancete', to: '/admin/balancete', label: 'Balancete', icon: ListChecks },
        { key: 'balanco', to: '/admin/balanco', label: 'Balanço patrimonial', icon: Scale },
        { key: 'dre', to: '/admin/dre', label: 'DRE', icon: LineChart },
        { key: 'patrimonio', to: '/admin/patrimonio', label: 'Patrimônio', icon: Landmark },
        { key: 'fechamento', to: '/admin/fechamento', label: 'Fechamento', icon: Lock, badge: pendingClose },
        { key: 'plano-de-contas', to: '/admin/plano-de-contas', label: 'Plano de contas', icon: Network },
      ],
    },
    {
      title: 'Recursos humanos',
      items: [
        { key: 'colaboradores', to: '/admin/colaboradores', label: 'Colaboradores', icon: Contact },
        { key: 'folha', to: '/admin/folha', label: 'Folha importada', icon: FileSpreadsheet, badge: payrollPending },
        { key: 'holerites', to: '/admin/holerites', label: 'Holerites', icon: FileLock2 },
        { key: 'relatorios-rh', to: '/admin/relatorios-rh', label: 'Relatórios de RH', icon: PieChart },
      ],
    },
    {
      title: 'Sistema',
      items: [
        { key: 'usuarios', to: '/admin/usuarios', label: 'Usuários', icon: UserCog },
        { key: 'auditoria', to: '/admin/auditoria', label: 'Logs de auditoria', icon: ShieldCheck },
        { key: 'configuracoes', to: '/admin/configuracoes', label: 'Configurações', icon: Settings },
      ],
    },
  ];
  return sections;
}

function keyFromPath(path: string) {
  const seg = path.replace(/^\/admin\/?/, '').split('/')[0];
  return seg || 'dashboard';
}

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const user = useCurrentUser();
  const sections = useAdminMenu();
  return (
    <div className="relative flex h-full flex-col overflow-hidden bg-gradient-to-b from-royal-800 via-royal-900 to-[#101b45] text-white">
      <div className="pointer-events-none absolute -bottom-16 -left-16 h-56 w-56 rounded-full bg-magenta-500/40 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-10 right-[-40px] h-40 w-40 rounded-full bg-sun-400/30 blur-3xl" />
      <div className="relative px-5 pb-4 pt-5">
        <Link to="/admin" onClick={onNavigate}>
          <Logo light tagline="backoffice" />
        </Link>
      </div>
      <nav className="scrollbar-thin relative flex-1 space-y-5 overflow-y-auto px-3 pb-6">
        {sections.map((s) => {
          const items = s.items.filter((i) => canAccess(user.role, i.key));
          if (!items.length) return null;
          return (
            <div key={s.title}>
              <p className="mb-1.5 px-3 text-[10px] font-bold uppercase tracking-[.18em] text-white/40">{s.title}</p>
              {items.map((i) => (
                <NavLink
                  key={i.key}
                  to={i.to}
                  end={i.to === '/admin'}
                  onClick={onNavigate}
                  className={({ isActive }) =>
                    cls('group mb-0.5 flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition', isActive ? 'bg-white text-royal-700 shadow-lg shadow-black/10' : 'text-white/80 hover:bg-white/10 hover:text-white')
                  }
                >
                  <i.icon className="h-[18px] w-[18px]" />
                  <span className="flex-1">{i.label}</span>
                  {!!i.badge && <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-magenta-500 px-1.5 text-[10px] font-bold text-white">{i.badge}</span>}
                </NavLink>
              ))}
            </div>
          );
        })}
      </nav>
      <Link to="/" onClick={onNavigate} className="relative m-3 flex items-center gap-2 rounded-xl bg-white/10 px-4 py-2.5 text-xs font-semibold text-sun-400 backdrop-blur hover:bg-white/15">
        <Store className="h-3.5 w-3.5" /> Ver loja online
      </Link>
    </div>
  );
}

function UserSwitcher() {
  const { db, api } = useStore();
  const user = useCurrentUser();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const h = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);
  return (
    <div ref={ref} className="relative">
      <button onClick={() => setOpen((v) => !v)} className="flex items-center gap-2 rounded-xl py-1 pl-1 pr-2 hover:bg-slate-100" aria-haspopup="menu" aria-expanded={open}>
        <Avatar name={user.name} color={user.avatarColor} />
        <span className="hidden text-left sm:block">
          <span className="block text-sm font-bold leading-tight text-ink">{user.name}</span>
          <span className="text-[11px] text-ink-soft">{ROLE_LABEL[user.role]}</span>
        </span>
        <ChevronDown className="h-4 w-4 text-ink-muted" />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-12 z-50 w-72 animate-fade-in rounded-2xl border border-slate-100 bg-white p-2 shadow-2xl">
          <p className="px-3 pb-2 pt-1 text-[11px] font-semibold uppercase tracking-wide text-ink-muted">Simular perfil de acesso</p>
          {db.users
            .filter((u) => u.active)
            .map((u) => (
              <button
                key={u.id}
                role="menuitem"
                onClick={() => {
                  api.setAdminUser(u.id);
                  setOpen(false);
                }}
                className={cls('flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left hover:bg-slate-50', u.id === user.id && 'bg-royal-50')}
              >
                <Avatar name={u.name} color={u.avatarColor} className="h-8 w-8 text-[11px]" />
                <span className="flex-1">
                  <span className="block text-sm font-semibold text-ink">{u.name}</span>
                  <span className="text-xs text-ink-soft">{ROLE_LABEL[u.role]}</span>
                </span>
              </button>
            ))}
          <button role="menuitem" onClick={() => { setOpen(false); api.adminLogout(); }} className="mt-1 flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm font-semibold text-rose-600 hover:bg-rose-50"><LogOut className="h-4 w-4" /> Sair</button>
          <p className="mt-1 border-t border-slate-100 px-3 pt-2 text-[11px] text-ink-muted">Os menus são ocultados conforme o perfil. Em produção, a autenticação seria real.</p>
        </div>
      )}
    </div>
  );
}

function Notifications() {
  const { db } = useStore();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const h = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);
  const items = db.activities.slice(0, 8);
  return (
    <div ref={ref} className="relative">
      <IconButton icon={Bell} label="Notificações" badge={Math.min(9, db.activities.filter((a) => Date.now() - new Date(a.at).getTime() < 6 * 3600e3).length)} onClick={() => setOpen((v) => !v)} />
      {open && (
        <div className="absolute right-0 top-11 z-50 w-80 animate-fade-in rounded-2xl border border-slate-100 bg-white p-2 shadow-2xl">
          <p className="px-3 py-2 text-sm font-bold text-ink">Atividades recentes</p>
          {items.map((a) => (
            <div key={a.id} className="rounded-xl px-3 py-2 hover:bg-slate-50">
              <p className="text-sm text-ink">{a.text}</p>
              <p className="text-[11px] text-ink-muted">{relativeTime(a.at)}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function AdminLayout() {
  const { db } = useStore();
  const loc = useLocation();
  const navigate = useNavigate();
  const user = useCurrentUser();
  const loading = useSimulatedLoading(loc.pathname, 350);
  const [drawer, setDrawer] = useState(false);
  const [q, setQ] = useState('');
  const sections = useAdminMenu();
  const key = keyFromPath(loc.pathname);
  const allowed = canAccess(user.role, key);
  const flat = useMemo(() => sections.flatMap((s) => s.items), [sections]);
  const loggedIn = db.adminLoggedIn;

  useEffect(() => {
    setDrawer(false);
    document.querySelector('#admin-main')?.scrollTo(0, 0);
  }, [loc.pathname]);

  const bottom = ['dashboard', 'pedidos', 'whatsapp', 'financeiro', 'producao', 'contas-a-receber', 'artes'].filter((k) => canAccess(user.role, k)).slice(0, 4);

  // OP-029: sem sessão, nenhuma tela do backoffice é exibida
  if (!loggedIn) return <Navigate to={`/admin/entrar?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;

  return (
    <div className="flex h-screen overflow-hidden bg-canvas">
      <aside className="hidden w-64 shrink-0 lg:block">
        <Sidebar />
      </aside>

      {drawer && (
        <div className="fixed inset-0 z-50 bg-ink/40 lg:hidden" onClick={() => setDrawer(false)}>
          <div className="relative h-full w-72 animate-fade-in" onClick={(e) => e.stopPropagation()}>
            <Sidebar onNavigate={() => setDrawer(false)} />
            <button onClick={() => setDrawer(false)} className="absolute right-3 top-5 text-white/70" aria-label="Fechar menu">
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-16 shrink-0 items-center gap-3 border-b border-slate-100 bg-white/80 px-4 backdrop-blur sm:px-6">
          <IconButton icon={Menu} label="Menu" className="lg:hidden" onClick={() => setDrawer(true)} />
          <form
            className="hidden max-w-md flex-1 md:block"
            onSubmit={(e) => {
              e.preventDefault();
              navigate(`/admin/pedidos?q=${encodeURIComponent(q)}`);
            }}
          >
            <label className="relative block">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar pedidos por número, cliente ou telefone…" className="h-10 w-full rounded-xl bg-slate-100 pl-9 pr-3 text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-royal-500/30" />
            </label>
          </form>
          <div className="lg:hidden">
            <Logo compact />
          </div>
          <div className="ml-auto flex items-center gap-1">
            <IconButton icon={Store} label="Abrir loja" onClick={() => navigate('/')} />
            <Notifications />
            <UserSwitcher />
          </div>
        </header>

        <main id="admin-main" className="flex-1 overflow-y-auto px-4 pb-24 pt-6 sm:px-6 lg:pb-8">
          <div className="mx-auto max-w-[1400px]">
            {loading ? (
              <PageSkeleton />
            ) : allowed ? (
              <div className="animate-fade-in">
                <Outlet />
              </div>
            ) : (
              <EmptyState
                icon={Lock}
                title="Acesso restrito para este perfil"
                description={`O perfil "${ROLE_LABEL[user.role]}" não tem permissão para acessar este módulo. Troque o usuário no canto superior direito.`}
                action={
                  <Link to="/admin" className="font-semibold text-royal-600">
                    Voltar ao dashboard
                  </Link>
                }
              />
            )}
          </div>
        </main>

        <nav className="pb-safe fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-slate-200 bg-white lg:hidden">
          {bottom.map((k) => {
            const it = flat.find((x) => x.key === k)!;
            return (
              <NavLink key={k} to={it.to} end={it.to === '/admin'} className={({ isActive }) => cls('relative flex flex-col items-center gap-0.5 py-2.5 text-[10px] font-semibold', isActive ? 'text-royal-600' : 'text-ink-muted')}>
                <it.icon className="h-5 w-5" />
                <span className="truncate">{it.label}</span>
                {!!it.badge && <span className="absolute right-[22%] top-1.5 h-4 min-w-4 rounded-full bg-magenta-500 px-1 text-[10px] text-white">{it.badge}</span>}
              </NavLink>
            );
          })}
          <button onClick={() => setDrawer(true)} className="flex flex-col items-center gap-0.5 py-2.5 text-[10px] font-semibold text-ink-muted">
            <ClipboardList className="h-5 w-5" />
            Mais
          </button>
        </nav>
      </div>
    </div>
  );
}
