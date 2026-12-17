'use client';
import Link from 'next/link';
import { useState } from 'react';
import { errorMessage, post } from '@/lib/api';
import { Icon } from '@/components/Icon';

export default function ForgotPage() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await post('/auth/password/forgot', { email });
      setSent(true);
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <h1>Recuperar senha</h1>
      {sent ? (
        <div className="fv-msg fv-ok"><Icon name="ok" /><span>Se o e-mail estiver cadastrado, você receberá um link para criar uma nova senha. O link vale por 1 hora.</span></div>
      ) : (
        <form onSubmit={submit}>
          {err ? <div className="fv-msg fv-erro" role="alert"><Icon name="erro" /><span>{err}</span></div> : null}
          <div className="fv-campo"><label htmlFor="email">E-mail</label><input id="email" type="email" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} /></div>
          <button className={`fv-btn fv-prim${busy ? ' fv-carregando' : ''}`} type="submit" disabled={busy}>Enviar link</button>
        </form>
      )}
      <p className="at-entrada-link"><Link href="/entrar">Voltar para o login</Link></p>
    </>
  );
}
