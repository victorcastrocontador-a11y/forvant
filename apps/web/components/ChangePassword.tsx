'use client';
import { useState } from 'react';
import { errorMessage, post } from '@/lib/api';
import { Icon } from './Icon';
import { PasswordRules } from './PasswordRules';

export function ChangePassword({ onDone }: { onDone: () => void }) {
  const [cur, setCur] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (pw !== pw2) return setErr('As senhas não conferem.');
    setBusy(true);
    setErr(null);
    try {
      await post('/auth/password/change', { current: cur, next: pw });
      setCur(''); setPw(''); setPw2('');
      onDone();
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit}>
      {err ? <div className="fv-msg fv-erro" role="alert"><Icon name="erro" /><span>{err}</span></div> : null}
      <div className="fv-campo"><label htmlFor="cp-cur">Senha atual</label><input id="cp-cur" type="password" autoComplete="current-password" required value={cur} onChange={(e) => setCur(e.target.value)} /></div>
      <div className="fv-campo"><label htmlFor="cp-new">Nova senha</label><input id="cp-new" type="password" autoComplete="new-password" required value={pw} onChange={(e) => setPw(e.target.value)} /></div>
      <div className="fv-campo"><label htmlFor="cp-new2">Repita a nova senha</label><input id="cp-new2" type="password" autoComplete="new-password" required value={pw2} onChange={(e) => setPw2(e.target.value)} /></div>
      <PasswordRules value={pw} />
      <button className={`fv-btn fv-prim${busy ? ' fv-carregando' : ''}`} type="submit" disabled={busy}>Alterar senha</button>
    </form>
  );
}
