import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { useStore } from '../../store/StoreContext';
import { ProductArt } from '../../components/ProductArt';
import { isPublic, publicCategories } from '../../lib/offsetQuote';
import { Breadcrumbs } from '../../components/ui';

export default function Categories() {
  const { db } = useStore();
  return (
    <div className="mx-auto max-w-7xl px-4 py-8">
      <Breadcrumbs items={[{ label: 'Categorias' }]} />
      <h1 className="text-3xl font-extrabold tracking-tight">Categorias</h1>
      <p className="mt-1 text-ink-soft">Encontre o material ideal para cada momento do seu negócio.</p>
      <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
        {publicCategories(db).map((c, i) => {
          const count = db.products.filter((p) => p.categoryId === c.id && isPublic(p)).length;
          return (
            <Link key={c.id} to={`/produtos?categoria=${c.id}`} className="group overflow-hidden rounded-2xl border border-slate-100 bg-white shadow-soft transition hover:-translate-y-1 hover:shadow-lift">
              <div className="aspect-[13/9] overflow-hidden">
                <ProductArt kind={c.art} variant={i} className="transition duration-500 group-hover:scale-105" />
              </div>
              <div className="p-5">
                <div className="flex items-center justify-between">
                  <h2 className="font-bold">{c.name}</h2>
                  <span className="rounded-full bg-royal-50 px-2 py-0.5 text-[11px] font-semibold text-royal-700">{count} {count === 1 ? 'produto' : 'produtos'}</span>
                </div>
                <p className="mt-2 text-sm text-ink-soft">{c.description}</p>
                <span className="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-royal-600">
                  Ver produtos <ArrowRight className="h-4 w-4 transition group-hover:translate-x-1" />
                </span>
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
