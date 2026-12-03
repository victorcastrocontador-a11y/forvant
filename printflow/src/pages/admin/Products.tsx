import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Eye, Package, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import type { Product } from '../../types';
import { useStore } from '../../store/StoreContext';
import { Button, Card, ConfirmDialog, EmptyState, IconButton, Input, Modal, PageHeader, Select, Toggle } from '../../components/ui';
import { ProductArt } from '../../components/ProductArt';
import { ProductForm, validateProduct } from '../../components/admin/ProductForm';
import { useToast } from '../../components/Toast';
import { money, number, uid } from '../../lib/format';
import { startingPrice } from '../../lib/pricing';
import { CHANNEL_LABEL, isPublic } from '../../lib/offsetQuote';

const blank = (categoryId: string): Product => ({
  id: '',
  slug: '',
  priceVersion: 1,
  displayOrder: 99,
  internalNotes: '',
  name: '',
  categoryId,
  shortDescription: '',
  description: '',
  art: 'card',
  active: true,
  featured: false,
  channel: 'site_publico',
  productionType: 'Digital',
  productionDays: 3,
  basePrice: 30,
  minQuantity: 100,
  quantityMode: 'tiers',
  quantityTiers: [{ qty: 100, price: 0 }, { qty: 500, price: 40 }],
  unitPrice: 0,
  optionGroups: [{ id: uid('g'), label: 'Papel', line: 'material', required: true, choices: [{ id: uid('op'), label: 'Couchê 250g', price: 0, mode: 'fixed' }] }],
  rating: 5,
  sold: 0,
});

export default function Products() {
  const { db, api } = useStore();
  const toast = useToast();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const [channel, setChannel] = useState('');
  const [edit, setEdit] = useState<Product | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [del, setDel] = useState<Product | null>(null);
  const [saving, setSaving] = useState(false);

  const list = useMemo(() => db.products.filter((p) => (!cat || p.categoryId === cat) && (!channel || p.channel === channel) && (!q || p.name.toLowerCase().includes(q.toLowerCase()))), [db.products, q, cat, channel]);

  const save = () => {
    if (!edit) return;
    const e = validateProduct(edit);
    setErrors(e);
    if (Object.keys(e).length) return toast.error('Revise os campos do produto', Object.values(e)[0]);
    setSaving(true);
    setTimeout(() => {
      try { api.saveProduct({ ...edit, id: edit.id || `${edit.name.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${uid().slice(0, 4)}` });
      toast.success('Produto salvo', 'Alterações gravadas no LocalStorage.');
      setEdit(null); } catch (err) { toast.error('Não foi possível salvar', (err as Error).message); }
      setSaving(false);
    }, 400);
  };

  return (
    <div>
      <PageHeader title="Produtos" subtitle={`${db.products.length} produtos · ${db.products.filter(isPublic).length} na loja pública · ${db.products.filter((p) => p.active && p.channel === 'whatsapp_interno').length} só no atendimento`} crumbs={[{ label: 'Produtos' }]} actions={<Button icon={Plus} onClick={() => { setErrors({}); setEdit(blank(db.categories[0].id)); }}>Novo produto</Button>} />
      <Card className="mb-4 flex flex-col gap-2 p-4 sm:flex-row">
        <label className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar produto" className="pl-9" />
        </label>
        <Select value={cat} onChange={(e) => setCat(e.target.value)} className="sm:w-56" aria-label="Categoria">
          <option value="">Todas as categorias</option>
          {db.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </Select>
        <Select value={channel} onChange={(e) => setChannel(e.target.value)} className="sm:w-48" aria-label="Canal">
          <option value="">Todos os canais</option>
          {Object.entries(CHANNEL_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Select>
      </Card>

      {list.length ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {list.map((p, i) => (
            <Card key={p.id} padded={false} className="overflow-hidden">
              <div className="relative aspect-[16/9]">
                <ProductArt kind={p.art} variant={i} image={p.image} />
                {!p.active && <span className="absolute inset-0 flex items-center justify-center bg-white/60 text-sm font-bold text-ink-soft backdrop-blur-[1px]">Inativo</span>}
              </div>
              <div className="p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-bold">{p.name}</p>
                    <p className="text-xs text-ink-muted">{db.categories.find((c) => c.id === p.categoryId)?.name}</p>
                    <p className="mt-1 flex flex-wrap gap-1 text-[10px] font-semibold">
                      <span className={p.channel === 'whatsapp_interno' ? 'rounded bg-emerald-50 px-1.5 py-0.5 text-emerald-700' : 'rounded bg-royal-50 px-1.5 py-0.5 text-royal-700'}>{CHANNEL_LABEL[p.channel]}</span>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-ink-soft">{p.productionType}</span>
                    </p>
                  </div>
                  <Toggle checked={p.active} onChange={(v) => { api.saveProduct({ ...p, active: v }); toast.success(v ? 'Produto ativado' : 'Produto desativado', p.name); }} />
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2 text-center text-xs">
                  <div className="rounded-lg bg-slate-50 p-2"><p className="text-ink-muted">A partir</p><p className="font-bold">{money(startingPrice(p, db.settings))}</p></div>
                  <div className="rounded-lg bg-slate-50 p-2"><p className="text-ink-muted">Prazo</p><p className="font-bold">{p.productionDays}d</p></div>
                  <div className="rounded-lg bg-slate-50 p-2"><p className="text-ink-muted">Vendidos</p><p className="font-bold">{number(p.sold)}</p></div>
                </div>
                <div className="mt-3 flex justify-end gap-1">
                  {isPublic(p) && <Link to={`/produto/${p.id}`} target="_blank"><IconButton icon={Eye} label="Ver na loja" /></Link>}
                  <IconButton icon={Pencil} label="Editar" onClick={() => { setErrors({}); setEdit(structuredClone(p)); }} />
                  <IconButton icon={Trash2} label="Excluir" className="hover:text-rose-600" onClick={() => setDel(p)} />
                </div>
              </div>
            </Card>
          ))}
        </div>
      ) : (
        <Card><EmptyState icon={Package} title="Nenhum produto encontrado" action={<Button icon={Plus} onClick={() => setEdit(blank(db.categories[0].id))}>Cadastrar produto</Button>} /></Card>
      )}

      <Modal open={!!edit} onClose={() => setEdit(null)} size="xl" title={edit?.id ? 'Editar produto' : 'Novo produto'} subtitle="As alterações refletem imediatamente na loja e na calculadora." footer={<><Button variant="outline" onClick={() => setEdit(null)}>Cancelar</Button><Button onClick={save} loading={saving}>Salvar alterações</Button></>}>
        {edit && <ProductForm value={edit} onChange={setEdit} errors={errors} />}
      </Modal>

      <ConfirmDialog
        open={!!del}
        onClose={() => setDel(null)}
        title="Excluir produto?"
        message={<>O produto <b>{del?.name}</b> será removido do catálogo e dos carrinhos. Pedidos antigos continuam com o histórico.</>}
        confirmLabel="Excluir"
        onConfirm={() => { if (del) { api.deleteProduct(del.id); toast.success('Produto excluído'); } }}
      />
    </div>
  );
}
