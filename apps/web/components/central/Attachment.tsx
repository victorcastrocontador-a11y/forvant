'use client';
import { useQuery } from '@tanstack/react-query';
import { get } from '@/lib/api';
import { fmtBytes } from '@/lib/format';
import type { Attachment } from '@/lib/types';
import { Icon } from '../Icon';

/** Link assinado de curta duração, obtido sob demanda (cada acesso é auditado no servidor). */
function useSignedUrl(id: string, enabled: boolean, download = false) {
  return useQuery({
    queryKey: ['file-url', id, download],
    queryFn: () => get<{ url: string; expiresIn: number }>(`/attachments/${id}/url`, { download: download ? 1 : undefined }),
    enabled,
    staleTime: 240_000,
    gcTime: 240_000,
  });
}

async function openFile(id: string, download: boolean) {
  const w = download ? null : window.open('about:blank', '_blank', 'noopener');
  const r = await get<{ url: string }>(`/attachments/${id}/url`, { download: download ? 1 : undefined });
  if (w) w.location.href = r.url;
  else {
    const a = document.createElement('a');
    a.href = r.url;
    a.rel = 'noopener';
    if (download) a.download = '';
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
}

export function AttachmentView({ a }: { a: Attachment }) {
  const ready = a.status === 'ready';
  const isImage = ready && /^image\/(png|jpe?g|gif|webp)$/.test(a.mimeType);
  const isAudio = ready && a.mimeType.startsWith('audio/');
  const isVideo = ready && a.mimeType.startsWith('video/');
  const url = useSignedUrl(a.id, isImage || isAudio || isVideo);

  if (!ready)
    return (
      <div className="at-anexo at-anexo-pendente">
        <Icon name={a.status === 'failed' ? 'erro' : 'relogio'} />
        <span>{a.fileName}<small>{a.status === 'failed' ? 'Falha ao baixar o arquivo' : 'Processando…'}</small></span>
      </div>
    );
  if (isImage)
    return (
      <button type="button" className="at-anexo-img" onClick={() => openFile(a.id, false)} title="Abrir imagem">
        {url.data ? <img src={url.data.url} alt={a.fileName} loading="lazy" /> : <span className="at-anexo-img-ph"><Icon name="x-imagem" /></span>}
      </button>
    );
  if (isAudio) return url.data ? <audio className="at-anexo-audio" controls preload="none" src={url.data.url} /> : <div className="at-anexo"><Icon name="x-audio" />Áudio</div>;
  if (isVideo) return url.data ? <video className="at-anexo-video" controls preload="metadata" src={url.data.url} /> : <div className="at-anexo"><Icon name="x-play" />Vídeo</div>;
  return (
    <div className="at-anexo">
      <Icon name="arquivo" />
      <span className="at-anexo-nome">{a.fileName}<small>{[a.mimeType.split('/')[1]?.toUpperCase(), fmtBytes(a.sizeBytes)].filter(Boolean).join(' · ')}</small></span>
      <button type="button" className="fv-btn fv-peq" onClick={() => openFile(a.id, false)}>Abrir</button>
      <button type="button" className="fv-btn fv-peq at-btn-ic" onClick={() => openFile(a.id, true)} aria-label={`Baixar ${a.fileName}`} title="Baixar"><Icon name="baixar" /></button>
    </div>
  );
}

export { openFile };
