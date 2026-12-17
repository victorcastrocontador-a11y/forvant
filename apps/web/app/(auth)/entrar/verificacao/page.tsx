'use client';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { errorMessage, get, post } from '@/lib/api';
import { pendingStep } from '@/lib/session';
import type { Me } from '@/lib/types';
import { Icon } from '@/components/Icon';

function Verify() {
  const router = useRouter();
  const sp = useSearchParams();
  const qc = useQueryClient();
  const [code, setCode] = useState('');
  const [recovery, setRecovery] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await post('/auth/2fa/verify', { code: code.trim() });
      qc.clear();
      const me = await get<Me>('/auth/me');
      const v = sp.get('volta');
      router.replace(pendingStep(me) ?? (v && v.startsWith('/') && !v.startsWith('//') ? v : '/atendimentos'));
    } catch (e) {
      setErr(errorMessage(e));
      setBusy(false);
    }
  }

  return (
    <>
      <h1>Verificação em duas etapas</h1>
      <p className="fv-sub at-mb">{recovery ? 'Digite um dos seus códigos de recuperação. Cada código só pode ser usado uma vez.' : 'Abra o aplicativo autenticador e digite o código de 6 dígitos.'}</p>
      {err ? <div className="fv-msg fv-erro" role="alert"><Icon name="erro" /><span>{err}</span></div> : null}
      <form onSubmit={submit}>
        <div className="fv-campo">
          <label htmlFor="codigo">{recovery ? 'Código de recuperação' : 'Código'}</label>
          <input id="codigo" inputMode={recovery ? 'text' : 'numeric'} autoComplete="one-time-code" required autoFocus value={code} onChange={(e) => setCode(e.target.value)} maxLength={recovery ? 20 : 6} className={recovery ? '' : 'at-codigo'} />
        </div>
        <button className={`fv-btn fv-prim${busy ? ' fv-carregando' : ''}`} type="submit" disabled={busy}>Confirmar</button>
      </form>
      <p className="at-entrada-link"><button type="button" className="fv-btn fv-discreto fv-peq" onClick={() => { setRecovery(!recovery); setCode(''); }}>{recovery ? 'Usar o código do aplicativo' : 'Usar um código de recuperação'}</button></p>
    </>
  );
}

export default function VerifyPage() {
  return <Suspense><Verify /></Suspense>;
}
