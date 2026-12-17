'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { errorMessage, post } from '@/lib/api';
import { Icon } from '@/components/Icon';
import { PasswordRules } from '@/components/PasswordRules';

function Reset() {
  const sp = useSearchParams();
  const token = sp.get('token') ?? '';
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (pw !== pw2) return setErr('As senhas não conferem.');
    setBusy(true);
    setErr(null);
    try {
      await post('/auth/password/reset', { token, password: pw });
      setDone(true);
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  if (!token) return <div className="fv-msg fv-erro"><Icon name="erro" /><span>Link inválido. Solicite um novo em “Esqueci minha senha”.</span></div>;
  return (
    <>
      <h1>Nova senha</h1>
      {done ? (
        <>
          <div className="fv-msg fv-ok"><Icon name="ok" /><span>Senha alterada. Todas as sessões anteriores foram encerradas.</span></div>
          <Link className="fv-btn fv-prim" href="/entrar">Entrar</Link>
        </>
      ) : (
        <form onSubmit={submit}>
          {err ? <div className="fv-msg fv-erro" role="alert"><Icon name="erro" /><span>{err}</span></div> : null}
          <div className="fv-campo"><label htmlFor="pw">Nova senha</label><input id="pw" type="password" autoComplete="new-password" required value={pw} onChange={(e) => setPw(e.target.value)} /></div>
          <div className="fv-campo"><label htmlFor="pw2">Repita a nova senha</label><input id="pw2" type="password" autoComplete="new-password" required value={pw2} onChange={(e) => setPw2(e.target.value)} /></div>
          <PasswordRules value={pw} />
          <button className={`fv-btn fv-prim${busy ? ' fv-carregando' : ''}`} type="submit" disabled={busy}>Salvar senha</button>
        </form>
      )}
    </>
  );
}
export default function ResetPage() {
  return <Suspense><Reset /></Suspense>;
}
