'use client';
import { createContext, useCallback, useContext, useRef, useState } from 'react';
import { Icon } from './Icon';

type Tone = 'ok' | 'erro' | 'info' | 'alerta';
type T = { id: number; tone: Tone; text: string; action?: { label: string; onClick: () => void } };
const Ctx = createContext<(text: string, tone?: Tone, action?: T['action']) => void>(() => {});

const ICON: Record<Tone, string> = { ok: 'ok', erro: 'erro', info: 'info', alerta: 'alerta' };

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<T[]>([]);
  const seq = useRef(0);
  const push = useCallback((text: string, tone: Tone = 'ok', action?: T['action']) => {
    const id = ++seq.current;
    setItems((x) => [...x.slice(-3), { id, tone, text, action }]);
    setTimeout(() => setItems((x) => x.filter((i) => i.id !== id)), tone === 'erro' ? 7000 : 4500);
  }, []);
  return (
    <Ctx.Provider value={push}>
      {children}
      <div className="at-toasts" role="status" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={`fv-msg fv-${t.tone} at-toast`}>
            <Icon name={ICON[t.tone]} />
            <span>{t.text}</span>
            {t.action ? (
              <button className="fv-btn fv-peq" onClick={() => { t.action!.onClick(); setItems((x) => x.filter((i) => i.id !== t.id)); }}>
                {t.action.label}
              </button>
            ) : null}
            <button className="at-toast-x" aria-label="Fechar aviso" onClick={() => setItems((x) => x.filter((i) => i.id !== t.id))}>
              <Icon name="fechar" />
            </button>
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}
export const useToast = () => useContext(Ctx);
