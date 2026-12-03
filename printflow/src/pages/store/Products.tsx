import { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { PackageSearch, Search } from 'lucide-react';
import { useStore } from '../../store/StoreContext';
import { ProductCard } from '../../components/ProductCard';
import { Breadcrumbs, Button, EmptyState, Select } from '../../components/ui';
import { startingPrice } from '../../lib/pricing';
import { isPublic, publicCategories } from '../../lib/offsetQuote';
import { cls } from '../../lib/format';

export default function Products() {
  const { db } = useStore();
  const [params, setParams] = useSearchParams();
  const cat = params.get('categoria') ?? '';
  const q = params.get('q') ?? '';
  const sort = params.get('ordem') ?? 'relevancia';
  const set = (k: string, v: string) => {
    const n = new URLSearchParams(params);
    if (v) n.set(k, v);
    else n.delete(k);
    setParams(n, { replace: true });
  };
  const category = publicCategories(db).find((c) => c.id === cat);

  const list = useMemo(() => {
    const term = q.toLowerCase();
    const l = db.products.filter((p) => isPublic(p) && (!cat || p.categoryId === cat) && (!term || `${p.name} ${p.shortDescription}`.toLowerCase().includes(term)));
    if (sort === 'menor') l.sort((a, b) => startingPrice(a, db.settings) - startingPrice(b, db.settings));
    if (sort === 'maior') l.sort((a, b) => startingPrice(b, db.settings) - startingPrice(a, db.settings));
    if (sort === 'relevancia') l.sort((a, b) => a.displayOrder - b.displayOrder);
    if (sort === 'vendidos') l.sort((a, b) => b.sold - a.sold);
    return l;
  }, [db.products, db.settings, cat, q, sort]);

  return (
    <div className="mx-auto max-w-7xl px-4 py-8">
      <Breadcrumbs items={category ? [{ label: 'Produtos', to: '/produtos' }, { label: category.name }] : [{ label: 'Produtos' }]} />
      <h1 className="text-3xl font-extrabold tracking-tight">{category?.name ?? 'Todos os produtos'}</h1>
      <p className="mt-1 text-ink-soft">{category?.description ?? 'Configure online e receba o preço na hora.'}</p>

      <div className="mt-6 flex flex-col gap-3 md:flex-row md:items-center">
        <div className="flex gap-2 overflow-x-auto pb-1">
          <button onClick={() => set('categoria', '')} className={cls('shrink-0 rounded-full px-4 py-2 text-xs font-semibold transition', !cat ? 'bg-royal-600 text-white' : 'bg-white text-ink-soft ring-1 ring-slate-200 hover:text-ink')}>
            Todos
          </button>
          {publicCategories(db).map((c) => (
            <button key={c.id} onClick={() => set('categoria', c.id)} className={cls('shrink-0 rounded-full px-4 py-2 text-xs font-semibold transition', cat === c.id ? 'bg-royal-600 text-white' : 'bg-white text-ink-soft ring-1 ring-slate-200 hover:text-ink')}>
              {c.name}
            </button>
          ))}
        </div>
        <div className="flex gap-2 md:ml-auto">
          <label className="relative flex-1 md:w-56">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
            <input value={q} onChange={(e) => set('q', e.target.value)} placeholder="Buscar…" className="h-10 w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-sm focus:border-royal-500 focus:outline-none" />
          </label>
          <Select value={sort} onChange={(e) => set('ordem', e.target.value)} className="w-44" aria-label="Ordenar">
            <option value="relevancia">Destaques</option>
            <option value="vendidos">Mais vendidos</option>
            <option value="menor">Menor preço</option>
            <option value="maior">Maior preço</option>
          </Select>
        </div>
      </div>

      {list.length ? (
        <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {list.map((p, i) => (
            <ProductCard key={p.id} p={p} index={i} />
          ))}
        </div>
      ) : (
        <EmptyState icon={PackageSearch} title="Nenhum produto encontrado" description="Tente outra busca ou limpe os filtros." action={<Button variant="secondary" onClick={() => setParams({})}>Limpar filtros</Button>} />
      )}
    </div>
  );
}
