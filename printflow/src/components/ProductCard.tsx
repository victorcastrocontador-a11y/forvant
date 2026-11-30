import { Link } from 'react-router-dom';
import { ArrowRight, Clock, Star } from 'lucide-react';
import type { Product } from '../types';
import { money } from '../lib/format';
import { startingPrice } from '../lib/pricing';
import { useStore } from '../store/StoreContext';
import { ProductArt } from './ProductArt';

export function ProductCard({ p, index = 0 }: { p: Product; index?: number }) {
  const { db } = useStore();
  const cat = db.categories.find((c) => c.id === p.categoryId);
  return (
    <Link to={`/produto/${p.slug || p.id}`} className="group flex flex-col overflow-hidden rounded-2xl border border-slate-100 bg-white shadow-soft transition hover:-translate-y-1 hover:shadow-lift">
      <div className="relative aspect-[13/10] overflow-hidden">
        <ProductArt kind={p.art} variant={index} image={p.image} className="transition duration-500 group-hover:scale-105" />
        {p.featured && <span className="absolute left-3 top-3 rounded-full bg-sun-400 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-ink">Mais vendido</span>}
      </div>
      <div className="flex flex-1 flex-col p-4">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-grape-600">{cat?.name}</p>
        <h3 className="mt-1 font-bold text-ink">{p.name}</h3>
        <p className="mt-1 line-clamp-2 text-xs text-ink-soft">{p.shortDescription}</p>
        <div className="mt-3 flex items-center gap-3 text-[11px] text-ink-soft">
          <span className="flex items-center gap-1">
            <Star className="h-3.5 w-3.5 fill-sun-400 text-sun-400" /> {p.rating.toFixed(1)}
          </span>
          <span className="flex items-center gap-1">
            <Clock className="h-3.5 w-3.5" /> {p.productionDays} dias úteis
          </span>
        </div>
        <div className="mt-auto flex items-end justify-between pt-4">
          <div>
            <p className="text-[11px] text-ink-muted">a partir de</p>
            <p className="text-lg font-extrabold text-ink">{money(startingPrice(p, db.settings))}</p>
          </div>
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-royal-600 text-white transition group-hover:bg-magenta-500">
            <ArrowRight className="h-4 w-4" />
          </span>
        </div>
      </div>
    </Link>
  );
}
