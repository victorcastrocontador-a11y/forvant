import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { cls, uid } from '../lib/format';

type Kind = 'success' | 'error' | 'info';
interface ToastItem {
  id: string;
  kind: Kind;
  title: string;
  message?: string;
}

const Ctx = createContext<{ success: (t: string, m?: string) => void; error: (t: string, m?: string) => void; info: (t: string, m?: string) => void } | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const remove = useCallback((id: string) => setItems((l) => l.filter((x) => x.id !== id)), []);
  const push = useCallback(
    (kind: Kind, title: string, message?: string) => {
      const id = uid('t');
      setItems((l) => [...l.slice(-3), { id, kind, title, message }]);
      setTimeout(() => remove(id), 4200);
    },
    [remove],
  );
  const api = useMemo(
    () => ({
      success: (t: string, m?: string) => push('success', t, m),
      error: (t: string, m?: string) => push('error', t, m),
      info: (t: string, m?: string) => push('info', t, m),
    }),
    [push],
  );
  const icon = { success: CheckCircle2, error: AlertCircle, info: Info };
  const color = { success: 'text-emerald-500', error: 'text-rose-500', info: 'text-royal-600' };
  return (
    <Ctx.Provider value={api}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 top-4 z-[80] flex flex-col items-center gap-2 px-4 sm:inset-x-auto sm:right-4 sm:items-end">
        {items.map((t) => {
          const I = icon[t.kind];
          return (
            <div key={t.id} className="pointer-events-auto flex w-full max-w-sm animate-fade-in items-start gap-3 rounded-2xl border border-slate-100 bg-white p-4 shadow-2xl">
              <I className={cls('mt-0.5 h-5 w-5 shrink-0', color[t.kind])} />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-ink">{t.title}</p>
                {t.message && <p className="mt-0.5 text-xs text-ink-soft">{t.message}</p>}
              </div>
              <button onClick={() => remove(t.id)} className="text-ink-muted hover:text-ink" aria-label="Fechar aviso">
                <X className="h-4 w-4" />
              </button>
            </div>
          );
        })}
      </div>
    </Ctx.Provider>
  );
}

export function useToast() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useToast fora do ToastProvider');
  return v;
}
