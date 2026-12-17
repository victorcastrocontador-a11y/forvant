'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { errorMessage, get, post } from '@/lib/api';
import { pendingStep } from '@/lib/session';
import type { Me } from '@/lib/types';
import { Icon } from '@/components/Icon';

function safeNext(v: string | null) {
  return v && v.startsWith('/') && !v.startsWith('//') ? v : '/atendimentos';
}

function LoginForm() {
  const router = useRouter();
  const sp = useSearchParams();
  const qc = useQueryClient();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(sp.get('motivo') === 'expirada' ? 'Sua sessão expirou. Entre novamente.' : null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const r = await post<{ mfaRequired: boolean }>('/auth/login', { email, password });
      qc.clear();
      const next = safeNext(sp.get('volta'));
      if (r.mfaRequired) return router.replace(`/entrar/verificacao?volta=${encodeURIComponent(next)}`);
      const me = await get<Me>('/auth/me');
      router.replace(pendingStep(me) ?? next);
    } catch (e) {
      setErr(errorMessage(e));
      setBusy(false);
    }
  }

  return (
    <>
      <h1>Entrar</h1>
      {err ? <div className="fv-msg fv-erro" role="alert"><Icon name="erro" /><span>{err}</span></div> : null}
      <form onSubmit={submit}>
        <div className="fv-campo"><label htmlFor="email">E-mail</label><input id="email" type="email" autoComplete="username" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} /></div>
        <div className="fv-campo"><label htmlFor="senha">Senha</label><input id="senha" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></div>
        <button className={`fv-btn fv-prim${busy ? ' fv-carregando' : ''}`} type="submit" disabled={busy}>Entrar</button>
      </form>
      <p className="at-entrada-link"><Link href="/esqueci-senha">Esqueci minha senha</Link></p>
    </>
  );
}

export default function LoginPage() {
  return <Suspense><LoginForm /></Suspense>;
}
