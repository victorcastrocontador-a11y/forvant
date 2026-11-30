import { useState } from 'react';
import { Check, Download, FileImage, FileText, ImageOff, X } from 'lucide-react';
import type { ArtFile, ArtStatus } from '../../types';
import { useStore } from '../../store/StoreContext';
import { Button, Card, EmptyState, Field, Modal, PageHeader, Tabs, Textarea, Tooltip } from '../../components/ui';
import { StatusBadge } from '../../components/StatusBadge';
import { OrderDrawer } from '../../components/admin/OrderDrawer';
import { useToast } from '../../components/Toast';
import { cls, fmtDateTime } from '../../lib/format';

/**
 * TODO(armazenamento de arquivos): listar arquivos do bucket (S3/GCS), gerar miniaturas/preflight
 * (resolução, sangria, perfil de cor) e liberar download por URL assinada com expiração.
 */
export default function Arts() {
  const { db, api } = useStore();
  const toast = useToast();
  const [tab, setTab] = useState<'todas' | ArtStatus>('Aguardando análise');
  const [review, setReview] = useState<{ art: ArtFile; action: 'Aprovada' | 'Reprovada' } | null>(null);
  const [note, setNote] = useState('');
  const [order, setOrder] = useState<string | null>(null);
  const list = db.arts.filter((a) => tab === 'todas' || a.status === tab);
  const count = (s: ArtStatus) => db.arts.filter((a) => a.status === s).length;

  const confirm = () => {
    if (!review) return;
    if (review.action === 'Reprovada' && note.trim().length < 5) return toast.error('Descreva o motivo da reprovação');
    api.setArtStatus(review.art.id, review.action, note.trim());
    toast.success(`Arte ${review.action.toLowerCase()}`, review.action === 'Aprovada' ? 'Pedido liberado para produção.' : 'Pedido voltou para "Aguardando arte".');
    // TODO(serviço de e-mail / API do WhatsApp): avisar o cliente sobre aprovação/reprovação.
    setReview(null);
  };

  return (
    <div>
      <PageHeader title="Artes enviadas" subtitle="Confira os arquivos antes de liberar para produção." crumbs={[{ label: 'Artes enviadas' }]} />
      <div className="mb-4">
        <Tabs value={tab} onChange={setTab} tabs={[{ id: 'Aguardando análise', label: 'Aguardando análise', count: count('Aguardando análise') }, { id: 'Aprovada', label: 'Aprovadas', count: count('Aprovada') }, { id: 'Reprovada', label: 'Reprovadas', count: count('Reprovada') }, { id: 'todas', label: 'Todas', count: db.arts.length }]} />
      </div>
      {list.length ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {list.map((a) => {
            const isImg = /\.(png|jpe?g)$/i.test(a.fileName);
            const o = db.orders.find((x) => x.id === a.orderId);
            return (
              <Card key={a.id} className="flex flex-col">
                <div className="flex flex-wrap items-start gap-3">
                  <span className={cls('flex h-12 w-12 shrink-0 items-center justify-center rounded-xl', isImg ? 'bg-magenta-50 text-magenta-500' : 'bg-royal-50 text-royal-600')}>
                    {isImg ? <FileImage className="h-6 w-6" /> : <FileText className="h-6 w-6" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-bold" title={a.fileName}>{a.fileName}</p>
                    <p className="text-xs text-ink-muted">{(a.sizeKb / 1024).toFixed(1)} MB · {fmtDateTime(a.uploadedAt)}</p>
                  </div>
                  <StatusBadge status={a.status} />
                </div>
                <dl className="mt-4 grid grid-cols-2 gap-2 text-sm">
                  <div><dt className="text-xs text-ink-muted">Cliente</dt><dd className="truncate font-semibold">{a.customerName}</dd></div>
                  <div><dt className="text-xs text-ink-muted">Pedido</dt><dd>{o ? <button onClick={() => setOrder(o.id)} className="font-semibold text-royal-600 hover:underline">#{o.number}</button> : '—'}</dd></div>
                  <div className="col-span-2"><dt className="text-xs text-ink-muted">Produto</dt><dd className="font-semibold">{a.productName}</dd></div>
                </dl>
                {a.notes && <p className={cls('mt-3 rounded-xl p-2.5 text-xs', a.status === 'Reprovada' ? 'bg-rose-50 text-rose-700' : 'bg-slate-50 text-ink-soft')}>{a.notes}</p>}
                <div className="mt-auto flex flex-wrap gap-2 pt-4">
                  <Tooltip label="Download simulado">
                    <Button size="sm" variant="outline" icon={Download} onClick={() => toast.info('Download simulado', a.fileName)}>Baixar</Button>
                  </Tooltip>
                  {a.status !== 'Aprovada' && <Button size="sm" variant="success" icon={Check} onClick={() => { setNote(''); setReview({ art: a, action: 'Aprovada' }); }}>Aprovar</Button>}
                  {a.status !== 'Reprovada' && <Button size="sm" variant="outline" icon={X} className="text-rose-600" onClick={() => { setNote(''); setReview({ art: a, action: 'Reprovada' }); }}>Reprovar</Button>}
                </div>
              </Card>
            );
          })}
        </div>
      ) : (
        <Card><EmptyState icon={ImageOff} title="Nenhuma arte nesta lista" description="Quando clientes enviarem arquivos, eles aparecerão aqui." /></Card>
      )}

      <Modal
        open={!!review}
        onClose={() => setReview(null)}
        size="sm"
        title={review?.action === 'Aprovada' ? 'Aprovar arte' : 'Reprovar arte'}
        subtitle={review?.art.fileName}
        footer={<><Button variant="outline" onClick={() => setReview(null)}>Cancelar</Button><Button variant={review?.action === 'Aprovada' ? 'success' : 'danger'} onClick={confirm}>{review?.action === 'Aprovada' ? 'Aprovar' : 'Reprovar'}</Button></>}
      >
        <Field label="Observação" required={review?.action === 'Reprovada'} hint={review?.action === 'Reprovada' ? 'Explique ao cliente o que precisa ser corrigido.' : 'Opcional'}>
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder={review?.action === 'Reprovada' ? 'Ex.: resolução abaixo de 300 dpi, falta sangria de 3 mm…' : 'Ex.: cores conferidas.'} />
        </Field>
      </Modal>
      <OrderDrawer orderId={order} onClose={() => setOrder(null)} />
    </div>
  );
}
