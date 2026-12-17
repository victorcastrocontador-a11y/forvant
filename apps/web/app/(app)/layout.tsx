'use client';
import { useQueryClient } from '@tanstack/react-query';
import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect } from 'react';
import { ApiError, setUnauthorizedHandler } from '@/lib/api';
import { MeProvider, pendingStep, useMeQuery } from '@/lib/session';
import { Shell } from '@/components/Shell';
import { Loading } from '@/components/ui';

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const qc = useQueryClient();
  const me = useMeQuery();

  const toLogin = useCallback(
    (code?: string) => {
      if (code === 'mfa_required') return router.replace('/entrar/verificacao');
      qc.clear();
      router.replace(`/entrar?motivo=expirada&volta=${encodeURIComponent(pathname)}`);
    },
    [router, qc, pathname],
  );
  useEffect(() => setUnauthorizedHandler(toLogin), [toLogin]);

  useEffect(() => {
    if (me.error instanceof ApiError && me.error.status === 401) router.replace(`/entrar?volta=${encodeURIComponent(pathname)}`);
    if (me.data) {
      const step = pendingStep(me.data);
      if (step) router.replace(step);
    }
  }, [me.error, me.data, router, pathname]);

  if (!me.data || pendingStep(me.data)) {
    return (
      <div className="at-tela-cheia">
        {me.error && !(me.error instanceof ApiError && me.error.status === 401) ? (
          <div className="fv-msg fv-erro">Não foi possível conectar ao servidor. <button className="fv-btn fv-peq" onClick={() => me.refetch()}>Tentar novamente</button></div>
        ) : (
          <Loading />
        )}
      </div>
    );
  }
  return (
    <MeProvider value={me.data}>
      <Shell onRevoked={toLogin}>{children}</Shell>
    </MeProvider>
  );
}
