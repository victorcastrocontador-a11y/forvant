import { useEffect, useId, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ChevronRight, Home, Inbox, Loader2, X, type LucideIcon } from 'lucide-react';
import { cls, initials } from '../lib/format';

/* ---------------- Button ---------------- */

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'success' | 'gradient' | 'outline';
const variants: Record<Variant, string> = {
  primary: 'bg-royal-600 text-white hover:bg-royal-700 shadow-sm shadow-royal-600/30',
  gradient: 'bg-gradient-to-r from-royal-600 via-grape-600 to-magenta-500 text-white hover:brightness-110 shadow-lg shadow-grape-600/25',
  secondary: 'bg-royal-50 text-royal-700 hover:bg-royal-100',
  outline: 'border border-slate-200 bg-white text-ink hover:bg-slate-50',
  ghost: 'text-ink-soft hover:bg-slate-100 hover:text-ink',
  danger: 'bg-rose-600 text-white hover:bg-rose-700',
  success: 'bg-emerald-600 text-white hover:bg-emerald-700',
};
const sizes = { sm: 'h-8 px-3 text-xs gap-1.5', md: 'h-10 px-4 text-sm gap-2', lg: 'h-12 px-6 text-base gap-2' };

export function Button({
  variant = 'primary',
  size = 'md',
  icon: Icon,
  loading,
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: keyof typeof sizes; icon?: LucideIcon; loading?: boolean }) {
  return (
    <button
      {...rest}
      disabled={rest.disabled || loading}
      className={cls(
        'inline-flex items-center justify-center rounded-xl font-semibold transition-all active:scale-[.98] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-royal-500 focus-visible:ring-offset-2',
        variants[variant],
        sizes[size],
        className,
      )}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : Icon ? <Icon className={size === 'sm' ? 'h-3.5 w-3.5' : 'h-4 w-4'} /> : null}
      {children}
    </button>
  );
}

export function IconButton({ icon: Icon, label, className, badge, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { icon: LucideIcon; label: string; badge?: number }) {
  return (
    <Tooltip label={label}>
      <button
        aria-label={label}
        {...rest}
        className={cls('relative inline-flex h-9 w-9 items-center justify-center rounded-xl text-ink-soft transition hover:bg-slate-100 hover:text-ink', className)}
      >
        <Icon className="h-[18px] w-[18px]" />
        {!!badge && (
          <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-magenta-500 px-1 text-[10px] font-bold text-white">{badge}</span>
        )}
      </button>
    </Tooltip>
  );
}

/* ---------------- Tooltip ---------------- */

export function Tooltip({ label, children, side = 'top', align = 'center' }: { label: string; children: ReactNode; side?: 'top' | 'bottom'; align?: 'center' | 'end' }) {
  return (
    <span className="group/tt relative inline-flex">
      {children}
      <span
        role="tooltip"
        className={cls(
          'pointer-events-none absolute z-50 hidden whitespace-nowrap rounded-lg bg-ink px-2 py-1 text-[11px] font-medium text-white shadow-lg group-hover/tt:block group-focus-within/tt:block',
          side === 'top' ? 'bottom-full mb-2' : 'top-full mt-2',
          align === 'center' ? 'left-1/2 -translate-x-1/2' : 'right-0',
        )}
      >
        {label}
      </span>
    </span>
  );
}

/* ---------------- Card ---------------- */

export function Card({ className, children, padded = true }: { className?: string; children: ReactNode; padded?: boolean }) {
  return <div className={cls('rounded-2xl border border-slate-100 bg-white shadow-soft', padded && 'p-5', className)}>{children}</div>;
}

export function CardHeader({ title, subtitle, icon: Icon, action, iconClass }: { title: string; subtitle?: string; icon?: LucideIcon; action?: ReactNode; iconClass?: string }) {
  return (
    <div className="mb-4 flex items-start justify-between gap-3">
      <div className="flex items-center gap-3">
        {Icon && (
          <span className={cls('flex h-10 w-10 shrink-0 items-center justify-center rounded-xl', iconClass ?? 'bg-royal-50 text-royal-600')}>
            <Icon className="h-5 w-5" />
          </span>
        )}
        <div>
          <h3 className="font-bold text-ink">{title}</h3>
          {subtitle && <p className="text-xs text-ink-soft">{subtitle}</p>}
        </div>
      </div>
      {action}
    </div>
  );
}

/* ---------------- Form controls ---------------- */

/** Largura total, a menos que o chamador defina uma largura própria (evita conflito w-full × w-40). */
const widthOf = (c?: string) => (c && /(^|\s)w-/.test(c) ? '' : 'w-full');

const inputBase =
  'rounded-xl border border-slate-200 bg-white px-3 text-sm text-ink placeholder:text-ink-muted transition focus:border-royal-500 focus:outline-none focus:ring-4 focus:ring-royal-500/10 disabled:bg-slate-50';

/** `group`: para conjuntos de botões/controles (evita que o <label> vire o nome acessível do primeiro botão). */
export function Field({ label, error, hint, children, required, className, group }: { label: string; error?: string; hint?: string; children: ReactNode; required?: boolean; className?: string; group?: boolean }) {
  const Tag = group ? 'div' : 'label';
  return (
    <Tag className={cls('block', className)} {...(group ? { role: 'group', 'aria-label': label } : {})}>
      <span className="mb-1.5 block text-xs font-semibold text-ink-soft">
        {label} {required && <span className="text-magenta-500">*</span>}
      </span>
      {children}
      {error ? <span className="mt-1 block text-xs font-medium text-rose-600">{error}</span> : hint ? <span className="mt-1 block text-xs text-ink-muted">{hint}</span> : null}
    </Tag>
  );
}

export function Input({ className, invalid, ...rest }: InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }) {
  return <input {...rest} className={cls(inputBase, widthOf(className), 'h-10', invalid && 'border-rose-400 focus:border-rose-500 focus:ring-rose-500/10', className)} />;
}

export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select {...rest} className={cls(inputBase, widthOf(className), 'h-10 pr-8', className)}>
      {children}
    </select>
  );
}

export function Textarea({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...rest} className={cls(inputBase, 'w-full min-h-[88px] py-2.5', className)} />;
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label?: string }) {
  const id = useId();
  return (
    <label htmlFor={id} className="inline-flex cursor-pointer items-center gap-2 text-sm text-ink">
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={cls('relative h-6 w-11 rounded-full transition', checked ? 'bg-emerald-500' : 'bg-slate-300')}
      >
        <span className={cls('absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all', checked ? 'left-[22px]' : 'left-0.5')} />
      </button>
      {label}
    </label>
  );
}

/* ---------------- Modal / Drawer / Confirm ---------------- */

function useEscape(open: boolean, onClose: () => void) {
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', h);
      document.body.style.overflow = '';
    };
  }, [open, onClose]);
}

export function Modal({ open, onClose, title, subtitle, children, footer, size = 'md' }: { open: boolean; onClose: () => void; title: string; subtitle?: string; children: ReactNode; footer?: ReactNode; size?: 'sm' | 'md' | 'lg' | 'xl' }) {
  useEscape(open, onClose);
  if (!open) return null;
  const w = { sm: 'max-w-md', md: 'max-w-xl', lg: 'max-w-3xl', xl: 'max-w-5xl' }[size];
  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-ink/40 backdrop-blur-sm sm:items-center sm:p-4" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cls('flex max-h-[92vh] w-full animate-fade-in flex-col rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl', w)}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-6 py-4">
          <div>
            <h2 className="text-lg font-bold text-ink">{title}</h2>
            {subtitle && <p className="text-sm text-ink-soft">{subtitle}</p>}
          </div>
          <IconButton icon={X} label="Fechar" onClick={onClose} />
        </div>
        <div className="overflow-y-auto px-6 py-5">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 px-6 py-4">{footer}</div>}
      </div>
    </div>
  );
}

export function Drawer({ open, onClose, title, subtitle, children, footer }: { open: boolean; onClose: () => void; title: string; subtitle?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  useEscape(open, onClose);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[55] flex justify-end bg-ink/30 backdrop-blur-[2px]" onMouseDown={onClose}>
      <aside role="dialog" aria-modal="true" aria-label={title} className="flex h-full w-full max-w-2xl animate-slide-in flex-col bg-canvas shadow-2xl" onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 bg-white px-6 py-4">
          <div>
            <h2 className="text-lg font-bold text-ink">{title}</h2>
            {subtitle && <div className="text-sm text-ink-soft">{subtitle}</div>}
          </div>
          <IconButton icon={X} label="Fechar" onClick={onClose} />
        </div>
        <div className="flex-1 overflow-y-auto p-6">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 bg-white px-6 py-4">{footer}</div>}
      </aside>
    </div>
  );
}

export function ConfirmDialog({ open, title, message, confirmLabel = 'Confirmar', onConfirm, onClose, danger = true }: { open: boolean; title: string; message: ReactNode; confirmLabel?: string; onConfirm: () => void; onClose: () => void; danger?: boolean }) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      size="sm"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Voltar
          </Button>
          <Button
            variant={danger ? 'danger' : 'primary'}
            onClick={() => {
              onConfirm();
              onClose();
            }}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="flex gap-4">
        <span className={cls('flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl', danger ? 'bg-rose-50 text-rose-600' : 'bg-royal-50 text-royal-600')}>
          <AlertTriangle className="h-5 w-5" />
        </span>
        <div className="text-sm text-ink-soft">{message}</div>
      </div>
    </Modal>
  );
}

/* ---------------- Misc ---------------- */

export function EmptyState({ icon: Icon = Inbox, title, description, action }: { icon?: LucideIcon; title: string; description?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <div className="relative mb-4">
        <div className="absolute inset-0 rotate-6 rounded-3xl bg-gradient-to-br from-sun-400/40 to-magenta-500/30" />
        <div className="relative flex h-16 w-16 items-center justify-center rounded-3xl bg-white shadow-soft">
          <Icon className="h-7 w-7 text-royal-600" />
        </div>
      </div>
      <h3 className="font-bold text-ink">{title}</h3>
      {description && <p className="mt-1 max-w-sm text-sm text-ink-soft">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export interface Crumb {
  label: string;
  to?: string;
}

export function Breadcrumbs({ items, home = '/' }: { items: Crumb[]; home?: string }) {
  return (
    <nav aria-label="Breadcrumb" className="mb-2 flex flex-wrap items-center gap-1 text-xs text-ink-muted">
      <Link to={home} className="flex items-center hover:text-royal-600" aria-label="Início">
        <Home className="h-3.5 w-3.5" />
      </Link>
      {items.map((c, i) => (
        <span key={i} className="flex items-center gap-1">
          <ChevronRight className="h-3 w-3" />
          {c.to ? (
            <Link to={c.to} className="hover:text-royal-600">
              {c.label}
            </Link>
          ) : (
            <span className="font-medium text-ink-soft">{c.label}</span>
          )}
        </span>
      ))}
    </nav>
  );
}

export function PageHeader({ title, subtitle, crumbs, actions, home = '/admin' }: { title: string; subtitle?: string; crumbs?: Crumb[]; actions?: ReactNode; home?: string }) {
  return (
    <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        {crumbs && <Breadcrumbs items={crumbs} home={home} />}
        <h1 className="text-2xl font-extrabold tracking-tight text-ink">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-ink-soft">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

const statGradients = {
  royal: 'from-royal-600 to-royal-500',
  magenta: 'from-magenta-600 to-magenta-500',
  sun: 'from-amber-500 to-sun-400',
  tangerine: 'from-tangerine-600 to-tangerine-500',
  grape: 'from-grape-700 to-grape-500',
  emerald: 'from-emerald-600 to-emerald-500',
};

export function StatCard({ label, value, icon: Icon, color = 'royal', hint, trend }: { label: string; value: string; icon: LucideIcon; color?: keyof typeof statGradients; hint?: string; trend?: number }) {
  return (
    <div className={cls('relative overflow-hidden rounded-2xl bg-gradient-to-br p-4 text-white shadow-soft sm:p-5', statGradients[color])}>
      <svg className="absolute -right-4 -top-6 h-28 w-28 opacity-20" viewBox="0 0 100 100" aria-hidden>
        <circle cx="50" cy="50" r="48" fill="white" />
      </svg>
      <svg className="absolute bottom-0 right-0 h-12 w-32 opacity-30" viewBox="0 0 120 40" preserveAspectRatio="none" aria-hidden>
        <path d="M0 35 C 20 30, 30 10, 50 18 S 80 35, 95 15 S 115 5, 120 8" fill="none" stroke="white" strokeWidth="3" />
      </svg>
      <div className="relative flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/20 backdrop-blur">
          <Icon className="h-5 w-5" />
        </span>
        <div className="min-w-0">
          <p className="truncate text-xs font-medium text-white/85">{label}</p>
          <p className="mt-0.5 truncate text-xl font-extrabold tracking-tight sm:text-2xl">{value}</p>
          {(hint || trend !== undefined) && (
            <p className="mt-1 text-[11px] font-medium text-white/85">
              {trend !== undefined && <span className="mr-1">{trend >= 0 ? '↑' : '↓'} {Math.abs(trend)}%</span>}
              {hint}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: string; count?: number }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="flex gap-1 overflow-x-auto rounded-xl bg-slate-100 p-1">
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          onClick={() => onChange(t.id)}
          className={cls('flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition', value === t.id ? 'bg-white text-royal-700 shadow-sm' : 'text-ink-soft hover:text-ink')}
        >
          {t.label}
          {t.count !== undefined && <span className={cls('rounded-full px-1.5 text-[10px]', value === t.id ? 'bg-royal-50' : 'bg-white/70')}>{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function Avatar({ name, className, color = 'from-royal-600 to-grape-600' }: { name: string; className?: string; color?: string }) {
  return (
    <span className={cls('flex shrink-0 items-center justify-center rounded-full font-bold text-white', color.startsWith('bg-') ? color : `bg-gradient-to-br ${color}`, className ?? 'h-9 w-9 text-xs')}>
      {initials(name)}
    </span>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cls('relative overflow-hidden rounded-xl bg-slate-200/70', className)}><div className="absolute inset-0 -translate-x-full animate-[shimmer_1.2s_infinite] bg-gradient-to-r from-transparent via-white/60 to-transparent" /></div>;
}

export function PageSkeleton() {
  return (
    <div aria-busy="true" aria-label="Carregando" className="space-y-6">
      <div className="space-y-2">
        <Skeleton className="h-3 w-40" />
        <Skeleton className="h-7 w-64" />
      </div>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-24" />
        ))}
      </div>
      <Skeleton className="h-72" />
    </div>
  );
}

export function Pill({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cls('inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold', className ?? 'bg-slate-100 text-ink-soft')}>{children}</span>;
}

/** Tabela responsiva com rolagem horizontal. */
export function Table({ head, children, empty }: { head: ReactNode; children: ReactNode; empty?: ReactNode }) {
  return (
    <div className="-mx-5 overflow-x-auto">
      <table className="w-full min-w-[720px] text-sm">
        <thead>
          <tr className="border-b border-slate-100 text-left text-[11px] font-semibold uppercase tracking-wide text-ink-muted [&>th]:px-5 [&>th]:py-3">{head}</tr>
        </thead>
        <tbody className="divide-y divide-slate-50 [&>tr:hover]:bg-slate-50/70 [&>tr>td]:px-5 [&>tr>td]:py-3">{children}</tbody>
      </table>
      {empty}
    </div>
  );
}
