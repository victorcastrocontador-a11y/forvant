import { useEffect, useState } from 'react';
import { FileText, Send } from 'lucide-react';
import type { ItemConfig, Order, PriceBreakdown } from '../../types';
import { useStore } from '../../store/StoreContext';
import { Button, Field, Input, Modal, Select } from '../ui';
import { PriceSummary, ProductConfigurator } from '../ProductConfigurator';
import { useToast } from '../Toast';
import { calculatePrice, defaultConfig } from '../../lib/pricing';
import { maskPhone, onlyDigits } from '../../lib/format';

interface Props {
  open: boolean;
  onClose: () => void;
  preset?: { customerId?: string; name: string; phone: string };
  conversationId?: string;
  sendLabel?: string;
  onCreated?: (o: Order, b: PriceBreakdown) => void;
}

/** Configurador de orçamento usado em Orçamentos e no atendimento WhatsApp. */
export function QuoteBuilder({ open, onClose, preset, conversationId, sendLabel, onCreated }: Props) {
  const { db, api } = useStore();
  const toast = useToast();
  // Offset tem fluxo próprio (Orçamento Offset na conversa).
  const active = db.products.filter((p) => p.active && p.productionType !== 'Offset');
  const [productId, setProductId] = useState(active[0]?.id ?? '');
  const product = db.products.find((p) => p.id === productId);
  const [config, setConfig] = useState<ItemConfig | null>(product ? defaultConfig(product) : null);
  const [customerId, setCustomerId] = useState(preset?.customerId ?? '');
  const [name, setName] = useState(preset?.name ?? '');
  const [phone, setPhone] = useState(preset?.phone ?? '');
  const [showErr, setShowErr] = useState(false);

  useEffect(() => {
    if (!open) return;
    setCustomerId(preset?.customerId ?? '');
    setName(preset?.name ?? '');
    setPhone(preset?.phone ?? '');
    setShowErr(false);
  }, [open, preset?.customerId, preset?.name, preset?.phone]);

  const pickProduct = (id: string) => {
    setProductId(id);
    const p = db.products.find((x) => x.id === id);
    setConfig(p ? defaultConfig(p) : null);
    setShowErr(false);
  };

  const b = product && config ? calculatePrice(product, config, { settings: db.settings }) : null;

  const save = () => {
    if (!product || !config || !b) return;
    const errs = [...b.errors];
    if (!customerId && (name.trim().length < 2 || onlyDigits(phone).length < 10)) errs.push('Informe nome e telefone do cliente.');
    if (errs.length) {
      setShowErr(true);
      return toast.error('Revise o orçamento', errs[0]);
    }
    const c = db.customers.find((x) => x.id === customerId);
    const o = api.createQuote({ customerId: c?.id, name: c?.name ?? name, phone: c?.phone ?? phone, productId: product.id, config, channel: conversationId ? 'whatsapp' : 'site', conversationId });
    toast.success(`Orçamento #${o.number} criado`, 'Disponível em Orçamentos.');
    onCreated?.(o, b);
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title="Criar orçamento"
      subtitle="Configure o produto — o preço é calculado em tempo real."
      footer={
        <>
          <Button variant="outline" onClick={onClose}>Cancelar</Button>
          <Button variant={onCreated && conversationId ? 'success' : 'primary'} icon={onCreated && conversationId ? Send : FileText} onClick={save}>
            {sendLabel ?? 'Salvar orçamento'}
          </Button>
        </>
      }
    >
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Cliente">
              <Select value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
                <option value="">Novo cliente / contato</option>
                {db.customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
            </Field>
            <Field label="Produto" required>
              <Select value={productId} onChange={(e) => pickProduct(e.target.value)}>
                {active.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </Select>
            </Field>
            {!customerId && (
              <>
                <Field label="Nome" required><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
                <Field label="Telefone" required><Input value={phone} onChange={(e) => setPhone(maskPhone(e.target.value))} /></Field>
              </>
            )}
          </div>
          {product && config && <ProductConfigurator product={product} config={config} onChange={setConfig} showErrors={showErr} errors={b?.errors} />}
        </div>
        {b && (
          <div className="rounded-2xl bg-slate-50 p-5 lg:sticky lg:top-0 lg:self-start">
            <p className="mb-1 font-extrabold">Resumo do orçamento</p>
            <p className="mb-4 text-xs text-ink-soft">{b.summary.join(' · ')}</p>
            <PriceSummary b={b} showDelivery={false} />
          </div>
        )}
      </div>
    </Modal>
  );
}
