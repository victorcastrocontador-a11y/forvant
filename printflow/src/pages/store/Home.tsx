import { Link } from 'react-router-dom';
import { Award, Calculator, CheckCircle2, Headphones, MessageCircle, Palette, Printer, Quote, ShieldCheck, Sparkles, Star, Truck, Upload, Zap } from 'lucide-react';
import { useStore } from '../../store/StoreContext';
import { ProductArt } from '../../components/ProductArt';
import { ProductCard } from '../../components/ProductCard';
import { cls } from '../../lib/format';
import { isPublic, publicCategories } from '../../lib/offsetQuote';
import { useToast } from '../../components/Toast';

const catBg: Record<string, string> = {
  royal: 'from-royal-100 to-royal-50',
  magenta: 'from-magenta-100 to-magenta-50',
  sun: 'from-sun-100 to-sun-50',
  tangerine: 'from-tangerine-100 to-tangerine-50',
  grape: 'from-grape-100 to-grape-50',
  emerald: 'from-emerald-100 to-emerald-50',
};

export default function Home() {
  const { db } = useStore();
  const toast = useToast();
  const featured = db.products.filter((p) => isPublic(p) && p.featured).slice(0, 4);

  return (
    <div>
      {/* HERO */}
      <section className="relative overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-br from-royal-700 via-royal-600 to-grape-600" />
        <svg className="absolute inset-0 h-full w-full" preserveAspectRatio="none" viewBox="0 0 1440 560" aria-hidden>
          <path d="M900 0 C 1100 120, 1000 300, 1250 360 S 1440 460, 1440 560 L 1440 0 Z" fill="#D946EF" opacity=".55" />
          <path d="M1050 0 C 1180 90, 1150 200, 1320 230 S 1440 300, 1440 300 L 1440 0 Z" fill="#FACC15" opacity=".9" />
          <path d="M0 470 C 240 400, 420 560, 700 500 S 1000 560, 1100 560 L 0 560 Z" fill="#F97316" opacity=".35" />
          <circle cx="120" cy="90" r="160" fill="#fff" opacity=".05" />
        </svg>
        <div className="relative mx-auto grid max-w-7xl items-center gap-10 px-4 py-14 lg:grid-cols-2 lg:py-20">
          <div className="text-white">
            <span className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-xs font-semibold backdrop-blur">
              <Sparkles className="h-3.5 w-3.5 text-sun-400" /> Impressão personalizada com entrega rápida
            </span>
            <h1 className="mt-5 text-4xl font-extrabold leading-[1.05] tracking-tight sm:text-5xl lg:text-6xl">
              Sua marca impressa <span className="text-sun-400">do jeito certo</span>, no prazo certo.
            </h1>
            <p className="mt-5 max-w-lg text-base text-white/85 sm:text-lg">Configure o produto, veja o preço na hora, envie sua arte e acompanhe a produção online. Simples assim.</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link to="/produtos" className="inline-flex h-12 items-center gap-2 rounded-xl bg-sun-400 px-6 font-bold text-ink shadow-lg shadow-black/10 transition hover:brightness-105">
                <Calculator className="h-5 w-5" /> Calcular orçamento
              </Link>
              <Link to="/categorias" className="inline-flex h-12 items-center gap-2 rounded-xl bg-white/15 px-6 font-semibold text-white backdrop-blur transition hover:bg-white/25">
                Ver categorias
              </Link>
            </div>
            <div className="mt-8 flex flex-wrap gap-6 text-sm text-white/85">
              <span className="flex items-center gap-2"><Star className="h-4 w-4 fill-sun-400 text-sun-400" /> 4,9 de satisfação</span>
              <span className="flex items-center gap-2"><Truck className="h-4 w-4" /> Entrega em toda a região</span>
              <span className="flex items-center gap-2"><ShieldCheck className="h-4 w-4" /> Conferência de arte grátis</span>
            </div>
          </div>
          <div className="relative hidden lg:block">
            <div className="relative mx-auto aspect-square max-w-md">
              <div className="absolute left-0 top-6 w-56 rotate-[-8deg] overflow-hidden rounded-3xl bg-white shadow-2xl"><ProductArt kind="flyer" variant={1} /></div>
              <div className="absolute right-0 top-0 w-52 rotate-[7deg] overflow-hidden rounded-3xl bg-white shadow-2xl"><ProductArt kind="card" variant={0} /></div>
              <div className="absolute bottom-6 left-14 w-60 rotate-[3deg] overflow-hidden rounded-3xl bg-white shadow-2xl"><ProductArt kind="booklet" variant={3} /></div>
              <div className="absolute bottom-0 right-4 w-40 rotate-[-6deg] overflow-hidden rounded-3xl bg-white shadow-2xl"><ProductArt kind="sticker" variant={2} /></div>
              <div className="absolute left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center gap-3 rounded-2xl bg-white px-4 py-3 shadow-2xl">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600"><CheckCircle2 className="h-5 w-5" /></span>
                <span>
                  <span className="block text-xs text-ink-soft">Pedido #1048</span>
                  <span className="text-sm font-bold text-ink">Pronto para retirada</span>
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* CATEGORIAS */}
      <section className="mx-auto max-w-7xl px-4 py-14">
        <div className="mb-8 flex items-end justify-between gap-4">
          <div>
            <p className="text-sm font-bold uppercase tracking-wider text-magenta-500">Categorias</p>
            <h2 className="mt-1 text-3xl font-extrabold tracking-tight">O que vamos imprimir hoje?</h2>
          </div>
          <Link to="/categorias" className="hidden text-sm font-semibold text-royal-600 hover:underline sm:block">Ver todas →</Link>
        </div>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          {publicCategories(db).map((c, i) => (
            <Link key={c.id} to={`/produtos?categoria=${c.id}`} className={cls('group overflow-hidden rounded-2xl bg-gradient-to-br p-1 transition hover:-translate-y-1 hover:shadow-lift', catBg[c.color])}>
              <div className="aspect-[13/9] overflow-hidden rounded-xl">
                <ProductArt kind={c.art} variant={i} className="transition duration-500 group-hover:scale-110" />
              </div>
              <p className="px-3 py-3 text-sm font-bold text-ink">{c.name}</p>
            </Link>
          ))}
        </div>
      </section>

      {/* DESTAQUES */}
      <section className="bg-white py-14">
        <div className="mx-auto max-w-7xl px-4">
          <div className="mb-8 flex items-end justify-between">
            <div>
              <p className="text-sm font-bold uppercase tracking-wider text-royal-600">Destaques</p>
              <h2 className="mt-1 text-3xl font-extrabold tracking-tight">Os queridinhos dos clientes</h2>
            </div>
            <Link to="/produtos" className="text-sm font-semibold text-royal-600 hover:underline">Todos os produtos →</Link>
          </div>
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {featured.map((p, i) => (
              <ProductCard key={p.id} p={p} index={i} />
            ))}
          </div>
        </div>
      </section>

      {/* BENEFÍCIOS */}
      <section className="mx-auto max-w-7xl px-4 py-14">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { icon: Zap, t: 'Produção expressa', d: 'Precisa para amanhã? Temos opção super expressa em 1 dia útil.', c: 'bg-tangerine-50 text-tangerine-500' },
            { icon: Palette, t: 'Cores fiéis', d: 'Calibração diária e prova digital antes de imprimir.', c: 'bg-magenta-50 text-magenta-500' },
            { icon: Award, t: 'Acabamento premium', d: 'Laminação, verniz localizado, hot stamping e corte especial.', c: 'bg-sun-50 text-amber-600' },
            { icon: Headphones, t: 'Atendimento humano', d: 'Tire dúvidas pelo WhatsApp com quem entende de impressão.', c: 'bg-royal-50 text-royal-600' },
          ].map((b) => (
            <div key={b.t} className="rounded-2xl border border-slate-100 bg-white p-6 shadow-soft">
              <span className={cls('flex h-12 w-12 items-center justify-center rounded-2xl', b.c)}><b.icon className="h-6 w-6" /></span>
              <h3 className="mt-4 font-bold">{b.t}</h3>
              <p className="mt-1 text-sm text-ink-soft">{b.d}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ETAPAS */}
      <section className="relative overflow-hidden bg-ink py-16 text-white">
        <div className="absolute -right-20 top-0 h-72 w-72 rounded-full bg-grape-600/40 blur-3xl" />
        <div className="relative mx-auto max-w-7xl px-4">
          <p className="text-sm font-bold uppercase tracking-wider text-sun-400">Como funciona</p>
          <h2 className="mt-1 text-3xl font-extrabold tracking-tight">Do arquivo à sua mão em 4 etapas</h2>
          <div className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { icon: Calculator, t: 'Configure e calcule', d: 'Escolha tamanho, papel, quantidade e acabamento com preço em tempo real.' },
              { icon: Upload, t: 'Envie sua arte', d: 'Faça upload do PDF ou peça para criarmos para você.' },
              { icon: Printer, t: 'Produção', d: 'Conferimos o arquivo, aprovamos e imprimimos com acompanhamento online.' },
              { icon: Truck, t: 'Retire ou receba', d: 'Retirada na loja, motoboy ou Correios para todo o Brasil.' },
            ].map((s, i) => (
              <div key={s.t} className="relative rounded-2xl bg-white/5 p-6 ring-1 ring-white/10">
                <span className="absolute right-5 top-4 text-5xl font-black text-white/10">0{i + 1}</span>
                <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-royal-600 to-magenta-500"><s.icon className="h-6 w-6" /></span>
                <h3 className="mt-4 font-bold">{s.t}</h3>
                <p className="mt-1 text-sm text-white/70">{s.d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* DEPOIMENTOS */}
      <section className="mx-auto max-w-7xl px-4 py-16">
        <p className="text-sm font-bold uppercase tracking-wider text-grape-600">Depoimentos</p>
        <h2 className="mt-1 text-3xl font-extrabold tracking-tight">Quem imprime, recomenda</h2>
        <div className="mt-8 grid gap-5 md:grid-cols-3">
          {[
            { n: 'Ana Ribeiro', r: 'Confeitaria artesanal', t: 'Os adesivos das minhas embalagens ficaram perfeitos e chegaram antes do prazo. O cálculo online facilitou demais.', c: 'from-magenta-500 to-tangerine-500' },
            { n: 'Marcos Vieira', r: 'Academia de bairro', t: 'Pedi banner e panfletos pelo WhatsApp, recebi o orçamento na hora e retirei no dia seguinte. Atendimento nota 10.', c: 'from-royal-600 to-grape-600' },
            { n: 'Profª Sílvia Torres', r: 'Curso preparatório', t: 'As apostilas com wire-o ficaram com acabamento profissional. Acompanhar a produção pelo site é ótimo.', c: 'from-amber-500 to-magenta-500' },
          ].map((d) => (
            <figure key={d.n} className="rounded-2xl border border-slate-100 bg-white p-6 shadow-soft">
              <Quote className="h-8 w-8 text-sun-400" />
              <blockquote className="mt-3 text-sm text-ink-soft">“{d.t}”</blockquote>
              <figcaption className="mt-5 flex items-center gap-3">
                <span className={cls('flex h-10 w-10 items-center justify-center rounded-full bg-gradient-to-br text-sm font-bold text-white', d.c)}>{d.n[0]}</span>
                <span>
                  <span className="block text-sm font-bold">{d.n}</span>
                  <span className="text-xs text-ink-muted">{d.r} · depoimento fictício</span>
                </span>
                <span className="ml-auto flex">{[0, 1, 2, 3, 4].map((i) => <Star key={i} className="h-3.5 w-3.5 fill-sun-400 text-sun-400" />)}</span>
              </figcaption>
            </figure>
          ))}
        </div>
      </section>

      {/* WHATSAPP */}
      <section className="mx-auto max-w-7xl px-4 pb-16">
        <div className="relative overflow-hidden rounded-3xl bg-gradient-to-r from-emerald-500 to-teal-500 p-8 text-white sm:p-12">
          <svg className="absolute -right-10 -top-10 h-64 w-64 opacity-20" viewBox="0 0 100 100" aria-hidden><circle cx="50" cy="50" r="50" fill="#fff" /></svg>
          <div className="relative flex flex-col items-start gap-6 md:flex-row md:items-center md:justify-between">
            <div className="flex items-center gap-5">
              <span className="hidden h-16 w-16 items-center justify-center rounded-2xl bg-white/20 sm:flex"><MessageCircle className="h-8 w-8" /></span>
              <div>
                <h2 className="text-2xl font-extrabold">Prefere conversar? Chama no WhatsApp!</h2>
                <p className="mt-1 text-white/85">Orçamentos, dúvidas sobre arquivos e prazos com resposta rápida.</p>
              </div>
            </div>
            <button onClick={() => toast.info('WhatsApp simulado', 'Em produção, abriria a conversa com mensagem pré-preenchida.')} className="inline-flex h-12 items-center gap-2 rounded-xl bg-white px-6 font-bold text-emerald-700 shadow-lg transition hover:scale-[1.02]">
              <MessageCircle className="h-5 w-5" /> {db.settings.whatsapp}
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
