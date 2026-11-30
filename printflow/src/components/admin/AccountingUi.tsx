import { useMemo, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { Account } from '../../types';
import { useCurrentUser, useStore } from '../../store/StoreContext';
import { Select } from '../ui';
import { cls, fmtDateTime } from '../../lib/format';

export function AccountSelect({ value, onChange, analyticOnly = true, manualOnly = false, placeholder = 'Selecione a conta', className, id }: { value: string; onChange: (v: string) => void; analyticOnly?: boolean; manualOnly?: boolean; placeholder?: string; className?: string; id?: string }) {
  const { db } = useStore();
  return (
    <Select id={id} value={value} onChange={(e) => onChange(e.target.value)} className={className} aria-label="Conta contábil">
      <option value="">{placeholder}</option>
      {db.accounts.map((a) => (
        <option key={a.code} value={a.code} disabled={(analyticOnly && a.synthetic) || (manualOnly && (!a.active || !a.allowManual))}>
          {' '.repeat((a.code.split('.').length - 1) * 2)}
          {a.code} {a.name}
          {!a.active ? ' (inativa)' : ''}
        </option>
      ))}
    </Select>
  );
}

export const accountLabel = (accounts: Account[], code: string) => {
  const a = accounts.find((x) => x.code === code);
  return a ? `${a.code} ${a.name}` : code;
};

export function usePaged<T>(items: T[], size = 15) {
  const [page, setPage] = useState(1);
  const pages = Math.max(1, Math.ceil(items.length / size));
  const cur = Math.min(page, pages);
  const slice = useMemo(() => items.slice((cur - 1) * size, cur * size), [items, cur, size]);
  return { slice, page: cur, pages, setPage, total: items.length, size };
}

export function Pager({ page, pages, setPage, total, size }: { page: number; pages: number; setPage: (n: number) => void; total: number; size: number }) {
  if (total <= size) return <p className="mt-3 text-xs text-ink-muted">{total} registro(s)</p>;
  return (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-ink-soft">
      <span>
        {(page - 1) * size + 1}–{Math.min(page * size, total)} de {total}
      </span>
      <div className="flex items-center gap-1">
        <button className="rounded-lg p-1.5 hover:bg-slate-100 disabled:opacity-40" disabled={page === 1} onClick={() => setPage(page - 1)} aria-label="Página anterior">
          <ChevronLeft className="h-4 w-4" />
        </button>
        {Array.from({ length: pages }, (_, i) => i + 1)
          .filter((n) => n === 1 || n === pages || Math.abs(n - page) <= 1)
          .map((n, i, arr) => (
            <span key={n} className="flex items-center">
              {i > 0 && arr[i - 1] !== n - 1 && <span className="px-1">…</span>}
              <button onClick={() => setPage(n)} className={cls('h-7 min-w-7 rounded-lg px-2 font-semibold', n === page ? 'bg-royal-600 text-white' : 'hover:bg-slate-100')}>
                {n}
              </button>
            </span>
          ))}
        <button className="rounded-lg p-1.5 hover:bg-slate-100 disabled:opacity-40" disabled={page === pages} onClick={() => setPage(page + 1)} aria-label="Próxima página">
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

/** Rodapé obrigatório dos relatórios contábeis: período analisado, emissão e usuário. */
export function ReportMeta({ period }: { period: ReactNode }) {
  const u = useCurrentUser();
  return (
    <p className="mt-4 border-t border-dashed border-slate-200 pt-3 text-[11px] text-ink-muted">
      Período analisado: {period} · Emitido em {fmtDateTime(new Date().toISOString())} por {u.name} · Valores gerenciais — validar com o contador responsável antes de uso oficial.
    </p>
  );
}

export const monthLabel = (m: string) => {
  const s = new Date(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1, 1).toLocaleDateString('pt-BR', { month: 'short', year: 'numeric' }).replace('.', '');
  return s.charAt(0).toUpperCase() + s.slice(1);
};

export function DateRange({ from, to, onFrom, onTo }: { from: string; to: string; onFrom: (v: string) => void; onTo: (v: string) => void }) {
  return (
    <div className="flex items-center gap-2">
      <input type="date" value={from} onChange={(e) => onFrom(e.target.value)} aria-label="Data inicial" className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm" />
      <span className="text-xs text-ink-muted">até</span>
      <input type="date" value={to} onChange={(e) => onTo(e.target.value)} aria-label="Data final" className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm" />
    </div>
  );
}
