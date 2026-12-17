'use client';
import { createContext, useCallback, useContext, useEffect, useState } from 'react';

type Theme = 'claro' | 'escuro';
const Ctx = createContext<{ theme: Theme; toggle: () => void }>({ theme: 'claro', toggle: () => {} });

/** Tema claro/escuro, salvo no navegador. O script em layout.tsx aplica antes da renderização (sem piscar). */
export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useState<Theme>('claro');
  useEffect(() => {
    setTheme(document.documentElement.dataset.tema === 'escuro' ? 'escuro' : 'claro');
  }, []);
  const toggle = useCallback(() => {
    setTheme((t) => {
      const n = t === 'escuro' ? 'claro' : 'escuro';
      document.documentElement.dataset.tema = n;
      try {
        localStorage.setItem('fvt-tema', n);
      } catch {}
      return n;
    });
  }, []);
  return <Ctx.Provider value={{ theme, toggle }}>{children}</Ctx.Provider>;
}
export const useTheme = () => useContext(Ctx);

export const THEME_SCRIPT = `try{var t=localStorage.getItem('fvt-tema');if(!t&&window.matchMedia('(prefers-color-scheme: dark)').matches)t='escuro';if(t)document.documentElement.dataset.tema=t}catch(e){}`;
