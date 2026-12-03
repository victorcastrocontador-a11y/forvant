import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Clock, Home, LayoutGrid, LayoutDashboard, Mail, MapPin, Menu, MessageCircle, Phone, Search, ShieldCheck, ShoppingCart, User, X } from 'lucide-react';
import { Logo } from '../components/ProductArt';
import { IconButton, PageSkeleton, Tooltip } from '../components/ui';
import { useStore } from '../store/StoreContext';
import { useSimulatedLoading } from '../hooks/useSimulatedLoading';
import { publicCategories } from '../lib/offsetQuote';
import { cls } from '../lib/format';

const nav = [
  { to: '/', label: 'Início', end: true },
  { to: '/categorias', label: 'Categorias' },
  { to: '/produtos', label: 'Produtos' },
  { to: '/meus-pedidos', label: 'Meus pedidos' },
];

export default function StoreLayout() {
  const { db } = useStore();
  const loc = useLocation();
  const navigate = useNavigate();
  const loading = useSimulatedLoading(loc.pathname, 300);
  const [menu, setMenu] = useState(false);
  const [q, setQ] = useState('');
  const cartCount = db.cart.length;
  const customer = db.customers.find((c) => c.id === db.sessionCustomerId);

  useEffect(() => {
    window.scrollTo(0, 0);
    setMenu(false);
  }, [loc.pathname]);

  const submitSearch = (e: React.FormEvent) => {
    e.preventDefault();
    navigate(`/produtos${q ? `?q=${encodeURIComponent(q)}` : ''}`);
  };

  return (
    <div className="flex min-h-screen flex-col">
      <div className="hidden bg-ink text-xs text-white/80 sm:block">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-2">
          <span className="flex items-center gap-2">
            <ShieldCheck className="h-3.5 w-3.5 text-sun-400" /> Ambiente de demonstração — pagamentos e integrações são simulados
          </span>
          <Link to="/admin" className="flex items-center gap-1 font-semibold text-white hover:text-sun-400">
            <LayoutDashboard className="h-3.5 w-3.5" /> Acessar backoffice
          </Link>
        </div>
      </div>

      <header className="sticky top-0 z-40 border-b border-slate-100 bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-7xl items-center gap-4 px-4">
          <button className="lg:hidden" onClick={() => setMenu(true)} aria-label="Abrir menu">
            <Menu className="h-6 w-6" />
          </button>
          <Link to="/" aria-label="PrintFlow — início">
            <Logo />
          </Link>
          <nav className="ml-6 hidden items-center gap-1 lg:flex">
            {nav.map((n) => (
              <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => cls('rounded-lg px-3 py-2 text-sm font-semibold transition', isActive ? 'text-royal-600' : 'text-ink-soft hover:text-ink')}>
                {n.label}
              </NavLink>
            ))}
          </nav>
          <form onSubmit={submitSearch} className="ml-auto hidden max-w-xs flex-1 md:block">
            <label className="relative block">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar produtos…" className="h-10 w-full rounded-xl bg-slate-100 pl-9 pr-3 text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-royal-500/30" />
            </label>
          </form>
          <div className="ml-auto flex items-center gap-1 md:ml-2">
            <Tooltip label={customer ? customer.name : 'Entrar / cadastrar'} side="bottom">
              <Link to={customer ? '/minha-conta' : '/login'} className="flex h-10 items-center gap-2 rounded-xl px-2 text-sm font-semibold text-ink-soft hover:bg-slate-100">
                <User className="h-5 w-5" />
                <span className="hidden max-w-[120px] truncate xl:inline">{customer ? customer.name.split(' ')[0] : 'Entrar'}</span>
              </Link>
            </Tooltip>
            <Tooltip label="Carrinho" side="bottom" align="end">
              <Link to="/carrinho" className="relative flex h-10 w-10 items-center justify-center rounded-xl text-ink-soft hover:bg-slate-100" aria-label={`Carrinho com ${cartCount} itens`}>
                <ShoppingCart className="h-5 w-5" />
                {cartCount > 0 && <span className="absolute right-0.5 top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-magenta-500 px-1 text-[10px] font-bold text-white">{cartCount}</span>}
              </Link>
            </Tooltip>
          </div>
        </div>
      </header>

      {menu && (
        <div className="fixed inset-0 z-50 bg-ink/40 lg:hidden" onClick={() => setMenu(false)}>
          <div className="h-full w-72 animate-fade-in bg-white p-5" onClick={(e) => e.stopPropagation()}>
            <div className="mb-6 flex items-center justify-between">
              <Logo />
              <IconButton icon={X} label="Fechar menu" onClick={() => setMenu(false)} />
            </div>
            <form onSubmit={submitSearch} className="mb-4">
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar produtos…" className="h-10 w-full rounded-xl bg-slate-100 px-3 text-sm" />
            </form>
            {nav.map((n) => (
              <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => cls('block rounded-xl px-3 py-3 text-sm font-semibold', isActive ? 'bg-royal-50 text-royal-700' : 'text-ink')}>
                {n.label}
              </NavLink>
            ))}
            <Link to="/admin" className="mt-4 flex items-center gap-2 rounded-xl bg-ink px-3 py-3 text-sm font-semibold text-white">
              <LayoutDashboard className="h-4 w-4" /> Backoffice
            </Link>
          </div>
        </div>
      )}

      <main className="flex-1 pb-20 lg:pb-0">
        {loading ? (
          <div className="mx-auto max-w-7xl px-4 py-8">
            <PageSkeleton />
          </div>
        ) : (
          <div className="animate-fade-in">
            <Outlet />
          </div>
        )}
      </main>

      <Footer />

      {/* WhatsApp flutuante */}
      <Tooltip label="Fale conosco no WhatsApp" align="end">
        <a
          href="#whatsapp"
          onClick={(e) => e.preventDefault()}
          className="fixed bottom-24 right-4 z-30 flex h-14 w-14 items-center justify-center rounded-full bg-emerald-500 text-white shadow-xl shadow-emerald-500/30 transition hover:scale-105 lg:bottom-6"
          aria-label="WhatsApp (simulado)"
        >
          <MessageCircle className="h-6 w-6" />
        </a>
      </Tooltip>

      {/* Navegação inferior mobile */}
      <nav className="pb-safe fixed inset-x-0 bottom-0 z-40 grid grid-cols-4 border-t border-slate-200 bg-white lg:hidden">
        {[
          { to: '/', label: 'Início', icon: Home, end: true },
          { to: '/categorias', label: 'Categorias', icon: LayoutGrid },
          { to: '/carrinho', label: 'Carrinho', icon: ShoppingCart, badge: cartCount },
          { to: customer ? '/minha-conta' : '/login', label: 'Conta', icon: User },
        ].map((n) => (
          <NavLink key={n.label} to={n.to} end={n.end} className={({ isActive }) => cls('relative flex flex-col items-center gap-0.5 py-2.5 text-[11px] font-semibold', isActive ? 'text-royal-600' : 'text-ink-muted')}>
            <n.icon className="h-5 w-5" />
            {n.label}
            {!!n.badge && <span className="absolute right-[30%] top-1.5 h-4 min-w-4 rounded-full bg-magenta-500 px-1 text-[10px] text-white">{n.badge}</span>}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}

function Footer() {
  const { db } = useStore();
  return (
    <footer className="relative overflow-hidden bg-ink text-white/70">
      <div className="absolute -left-20 -top-20 h-60 w-60 rounded-full bg-royal-600/30 blur-3xl" />
      <div className="absolute -bottom-20 right-0 h-60 w-60 rounded-full bg-magenta-500/20 blur-3xl" />
      <div className="relative mx-auto grid max-w-7xl gap-10 px-4 py-14 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <Logo light />
          <p className="mt-4 text-sm">Impressão digital e offset com acabamento profissional, entregue rapidinho para o seu negócio crescer.</p>
          <div className="mt-4 flex gap-2">
            {['Pix', 'Cartão', 'Dinheiro'].map((m) => (
              <span key={m} className="rounded-lg bg-white/10 px-2 py-1 text-[11px] font-semibold text-white">
                {m}
              </span>
            ))}
          </div>
        </div>
        <div>
          <h4 className="mb-3 text-sm font-bold text-white">Produtos</h4>
          <ul className="space-y-2 text-sm">
            {publicCategories(db).slice(0, 6).map((c) => (
              <li key={c.id}>
                <Link to={`/produtos?categoria=${c.id}`} className="hover:text-white">
                  {c.name}
                </Link>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h4 className="mb-3 text-sm font-bold text-white">Ajuda</h4>
          <ul className="space-y-2 text-sm">
            <li><Link to="/meus-pedidos" className="hover:text-white">Acompanhar pedido</Link></li>
            <li><Link to="/login" className="hover:text-white">Minha conta</Link></li>
            <li><Link to="/categorias" className="hover:text-white">Todas as categorias</Link></li>
            <li><span>Guia de arquivos para impressão</span></li>
            <li><span>Política de trocas</span></li>
          </ul>
        </div>
        <div>
          <h4 className="mb-3 text-sm font-bold text-white">Atendimento</h4>
          <ul className="space-y-3 text-sm">
            <li className="flex gap-2"><MessageCircle className="h-4 w-4 shrink-0 text-emerald-400" /> {db.settings.whatsapp}</li>
            <li className="flex gap-2"><Phone className="h-4 w-4 shrink-0 text-sun-400" /> {db.settings.phone}</li>
            <li className="flex gap-2"><Mail className="h-4 w-4 shrink-0 text-magenta-500" /> {db.settings.email}</li>
            <li className="flex gap-2"><MapPin className="h-4 w-4 shrink-0 text-royal-500" /> {db.settings.address}</li>
            <li className="flex gap-2"><Clock className="h-4 w-4 shrink-0 text-tangerine-500" /> Seg a sex, 8h–18h · Sáb, 8h–12h</li>
          </ul>
        </div>
      </div>
      <div className="relative border-t border-white/10">
        <div className="mx-auto flex max-w-7xl flex-col gap-2 px-4 py-5 text-xs sm:flex-row sm:justify-between">
          <span>© {new Date().getFullYear()} PrintFlow · Demo fictícia para apresentação. CNPJ 00.000.000/0001-00</span>
          <span>Feito com React, TypeScript e Tailwind CSS</span>
        </div>
      </div>
    </footer>
  );
}
