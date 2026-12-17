'use client';
import { useState } from 'react';
import { errorMessage, post } from '@/lib/api';
import { Icon } from './Icon';

/** Ativação do 2FA: QR Code → código de confirmação → códigos de recuperação. */
export function MfaSetup({ onDone }: { onDone: () => void }) {
  const [setup, setSetup] = useState<{ secret: string; qr: string } | null>(null);
  const [code, setCode] = useState('');
  const [codes, setCodes] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function start() {
    setBusy(true);
    setErr(null);
    try {
      setSetup(await post('/auth/2fa/setup'));
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  async function enable(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const r = await post<{ recoveryCodes: string[] }>('/auth/2fa/enable', { code: code.trim() });
      setCodes(r.recoveryCodes);
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  if (codes)
    return (
      <div>
        <div className="fv-msg fv-ok"><Icon name="ok" /><span>Verificação em duas etapas ativada.</span></div>
        <p>Guarde estes <strong>códigos de recuperação</strong> em local seguro. Cada um permite entrar uma única vez caso você perca o celular. Eles não serão exibidos novamente.</p>
        <ul className="at-codigos">{codes.map((c) => <li key={c}><code>{c}</code></li>)}</ul>
        <div className="fv-acoes">
          <button className="fv-btn" type="button" onClick={() => navigator.clipboard?.writeText(codes.join('\n'))}><Icon name="copia" />Copiar</button>
          <button className="fv-btn fv-prim" type="button" onClick={onDone}>Concluir</button>
        </div>
      </div>
    );

  return (
    <div>
      {err ? <div className="fv-msg fv-erro" role="alert"><Icon name="erro" /><span>{err}</span></div> : null}
      {!setup ? (
        <>
          <p>Use um aplicativo autenticador (Google Authenticator, Microsoft Authenticator, 1Password, Authy…) para gerar um código a cada login.</p>
          <button className={`fv-btn fv-prim${busy ? ' fv-carregando' : ''}`} type="button" onClick={start} disabled={busy}>Começar</button>
        </>
      ) : (
        <form onSubmit={enable}>
          <ol className="at-passos">
            <li>Escaneie o QR Code no aplicativo autenticador.</li>
            <li>Digite o código de 6 dígitos que aparecer.</li>
          </ol>
          <div className="at-qr"><img src={setup.qr} alt="QR Code para o aplicativo autenticador" width={180} height={180} /></div>
          <p className="fv-mudo at-centro">Sem câmera? Digite a chave: <code className="at-chave">{setup.secret}</code></p>
          <div className="fv-campo"><label htmlFor="mfa-code">Código</label><input id="mfa-code" className="at-codigo" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required value={code} onChange={(e) => setCode(e.target.value)} /></div>
          <button className={`fv-btn fv-prim${busy ? ' fv-carregando' : ''}`} type="submit" disabled={busy}>Ativar</button>
        </form>
      )}
    </div>
  );
}
