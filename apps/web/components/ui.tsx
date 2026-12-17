'use client';
import { STATUS_LABELS, STATUS_TONE, initials } from '@/lib/format';
import { Icon } from './Icon';

export function StatusTag({ status }: { status: string }) {
  return <span className={`fv-tag ${STATUS_TONE[status] ?? ''}`}>{STATUS_LABELS[status] ?? status}</span>;
}

export function PriorityTag({ priority }: { priority: string }) {
  if (priority === 'normal') return null;
  const tone = priority === 'urgent' ? 'fv-erro' : priority === 'high' ? 'fv-alerta' : '';
  const label = { low: 'Baixa', high: 'Alta', urgent: 'Urgente' }[priority] ?? priority;
  return <span className={`fv-tag ${tone}`}><Icon name="x-raio" />{label}</span>;
}

export function Avatar({ name, size = 38, tone }: { name?: string | null; size?: number; tone?: 'cliente' }) {
  return (
    <span className={`fv-avatar${tone ? ' at-avatar-cliente' : ''}`} style={{ width: size, height: size, fontSize: Math.max(11, size / 3) }} aria-hidden>
      {initials(name)}
    </span>
  );
}

export function Presence({ status }: { status: string }) {
  return <span className={`at-presenca at-presenca-${status}`} aria-hidden />;
}

export function Empty({ icon = 'vazio', title, children }: { icon?: string; title: string; children?: React.ReactNode }) {
  return (
    <div className="fv-vazio">
      <Icon name={icon} />
      <strong>{title}</strong>
      {children ? <div className="at-vazio-txt">{children}</div> : null}
    </div>
  );
}

export function Loading({ label = 'Carregando…' }: { label?: string }) {
  return <div className="at-carregando" role="status"><span className="at-spinner" aria-hidden />{label}</div>;
}

export function ErrorBox({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const msg = error instanceof Error ? error.message : 'Não foi possível carregar.';
  return (
    <div className="fv-msg fv-erro">
      <Icon name="erro" />
      <span>{msg}</span>
      {onRetry ? <button className="fv-btn fv-peq" onClick={onRetry}>Tentar novamente</button> : null}
    </div>
  );
}

export function TagChip({ tag }: { tag: { name: string; color: string } }) {
  return <span className="at-etiqueta" style={{ ['--cor' as string]: tag.color }}>{tag.name}</span>;
}

/** Campo de formulário com rótulo (Forvant UI). */
export function Field({ label, help, children, id }: { label: string; help?: React.ReactNode; children: React.ReactNode; id?: string }) {
  return (
    <div className="fv-campo">
      <label htmlFor={id}>{label}</label>
      {children}
      {help ? <div className="fv-ajuda">{help}</div> : null}
    </div>
  );
}
