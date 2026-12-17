'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { api, del, errorMessage, get, patch, post } from '@/lib/api';
import { fmtDateTime, fmtRelative } from '@/lib/format';
import { useMe } from '@/lib/session';
import { ChangePassword } from '@/components/ChangePassword';
import { Dialog } from '@/components/Dialog';
import { Icon } from '@/components/Icon';
import { MfaSetup } from '@/components/MfaSetup';
import { useToast } from '@/components/Toast';
import { Avatar, ErrorBox, Loading } from '@/components/ui';

type Profile = { id: string; fullName: string; displayName: string; email: string; jobTitle: string | null; signature: string | null; totpEnabled: boolean; avatarKey: string | null; recoveryCodesLeft: number };
type Sess = { id: string; ip: string | null; userAgent: string | null; createdAt: string; lastSeenAt: string; current: boolean };

function device(ua: string | null) {
  if (!ua) return 'Dispositivo desconhecido';
  const b = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Navegador';
  const os = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Mac OS/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '';
  return os ? `${b} · ${os}` : b;
}

export default function PerfilPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const me = useMe();
  const p = useQuery({ queryKey: ['profile'], queryFn: () => get<Profile>('/me/profile') });
  const sessions = useQuery({ queryKey: ['sessions'], queryFn: () => get<Sess[]>('/auth/sessions') });
  const [f, setF] = useState({ displayName: '', signature: '' });
  const [dlg, setDlg] = useState<null | 'password' | 'mfa' | 'disable'>(null);
  const [pwd, setPwd] = useState('');
  useEffect(() => { if (p.data) setF({ displayName: p.data.displayName, signature: p.data.signature ?? '' }); }, [p.data]);

  const save = useMutation({ mutationFn: () => patch('/me/profile', { displayName: f.displayName, signature: f.signature || null }), onSuccess: () => { qc.invalidateQueries({ queryKey: ['profile'] }); qc.invalidateQueries({ queryKey: ['me'] }); toast('Perfil atualizado.'); }, onError: (e) => toast(errorMessage(e), 'erro') });
  const avatar = useMutation({
    mutationFn: (file: File) => { const fd = new FormData(); fd.append('file', file); return api('/me/avatar', { method: 'POST', form: fd }); },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['profile'] }); toast('Foto atualizada.'); },
    onError: (e) => toast(errorMessage(e), 'erro'),
  });
  const revoke = useMutation({ mutationFn: (id: string) => del(`/auth/sessions/${id}`), onSuccess: () => { qc.invalidateQueries({ queryKey: ['sessions'] }); toast('Sessão encerrada.'); } });
  const disable = useMutation({ mutationFn: () => post('/auth/2fa/disable', { password: pwd }), onSuccess: () => { setDlg(null); setPwd(''); qc.invalidateQueries({ queryKey: ['profile'] }); toast('Verificação em duas etapas desativada.', 'alerta'); }, onError: (e) => toast(errorMessage(e), 'erro') });

  if (p.isLoading) return <Loading />;
  if (p.error || !p.data) return <ErrorBox error={p.error} />;
  const prof = p.data;
  const mfaMandatory = me.mfaRequired;

  return (
    <div className="at-pagina">
      <div className="fv-cabecalho-pagina"><div><h1>Meu perfil</h1><p className="fv-sub">{me.role.name} · {prof.email}</p></div></div>
      <div className="at-grade-2">
        <section className="fv-card">
          <h2>Dados pessoais</h2>
          <div className="at-pessoa at-mb">
            {prof.avatarKey ? <img className="at-foto" src={`/api/v1/users/${prof.id}/avatar?v=${encodeURIComponent(prof.avatarKey)}`} alt="" width={64} height={64} /> : <Avatar name={prof.displayName} size={64} />}
            <label className="fv-btn fv-discreto">
              <Icon name="upload" />Alterar foto
              <input type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => { const file = e.target.files?.[0]; if (file) avatar.mutate(file); e.target.value = ''; }} />
            </label>
          </div>
          <form onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
            <div className="fv-campo"><label htmlFor="p-fn">Nome completo</label><input id="p-fn" value={prof.fullName} disabled /><div className="fv-ajuda">Alterado pelo administrador.</div></div>
            <div className="fv-campo"><label htmlFor="p-dn">Nome de exibição</label><input id="p-dn" required minLength={2} maxLength={80} value={f.displayName} onChange={(e) => setF({ ...f, displayName: e.target.value })} /><div className="fv-ajuda">É como o cliente verá seu nome na identificação do atendimento.</div></div>
            <div className="fv-campo"><label htmlFor="p-sg">Assinatura personalizada</label><input id="p-sg" maxLength={500} value={f.signature} onChange={(e) => setF({ ...f, signature: e.target.value })} placeholder="Em branco: usa o formato da organização" /></div>
            <button className={`fv-btn fv-prim${save.isPending ? ' fv-carregando' : ''}`}>Salvar</button>
          </form>
        </section>

        <section className="fv-card">
          <h2>Segurança</h2>
          <div className="at-linha-seg">
            <div><strong>Senha</strong><div className="fv-mudo">Mínimo de 12 caracteres, com letras, números e símbolos.</div></div>
            <button className="fv-btn" onClick={() => setDlg('password')}><Icon name="x-cadeado" />Alterar senha</button>
          </div>
          <div className="at-linha-seg">
            <div>
              <strong>Verificação em duas etapas</strong> {prof.totpEnabled ? <span className="fv-tag fv-ok">ativa</span> : <span className="fv-tag fv-alerta">inativa</span>}
              <div className="fv-mudo">{prof.totpEnabled ? `${prof.recoveryCodesLeft} código(s) de recuperação restantes.` : 'Proteja sua conta com um aplicativo autenticador.'}</div>
            </div>
            {prof.totpEnabled
              ? (!mfaMandatory ? <button className="fv-btn fv-perigo" onClick={() => setDlg('disable')}>Desativar</button> : <span className="fv-mudo">Obrigatória para seu perfil</span>)
              : <button className="fv-btn fv-prim" onClick={() => setDlg('mfa')}><Icon name="escudo" />Ativar</button>}
          </div>
        </section>
      </div>

      <section className="fv-card">
        <h2>Sessões ativas</h2>
        {sessions.isLoading ? <Loading /> : (
          <table className="fv-tabela">
            <thead><tr><th>Dispositivo</th><th>IP</th><th>Início</th><th>Última atividade</th><th /></tr></thead>
            <tbody>{sessions.data?.map((s) => (
              <tr key={s.id}>
                <td>{device(s.userAgent)} {s.current ? <span className="fv-tag fv-info">esta sessão</span> : null}</td>
                <td>{s.ip ?? '—'}</td>
                <td>{fmtDateTime(s.createdAt)}</td>
                <td>{fmtRelative(s.lastSeenAt)}</td>
                <td className="at-tabela-acoes">{!s.current ? <button className="fv-btn fv-discreto" onClick={() => revoke.mutate(s.id)}><Icon name="sair" />Encerrar</button> : null}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </section>

      <Dialog open={dlg === 'password'} onClose={() => setDlg(null)} title="Alterar senha">
        {dlg === 'password' ? <ChangePassword onDone={() => { setDlg(null); toast('Senha alterada. As demais sessões foram encerradas.'); qc.invalidateQueries({ queryKey: ['sessions'] }); }} /> : null}
      </Dialog>
      <Dialog open={dlg === 'mfa'} onClose={() => setDlg(null)} title="Ativar verificação em duas etapas">
        {dlg === 'mfa' ? <MfaSetup onDone={() => { setDlg(null); qc.invalidateQueries({ queryKey: ['profile'] }); qc.invalidateQueries({ queryKey: ['me'] }); }} /> : null}
      </Dialog>
      <Dialog open={dlg === 'disable'} onClose={() => setDlg(null)} title="Desativar verificação em duas etapas"
        actions={<><button className="fv-btn" onClick={() => setDlg(null)}>Cancelar</button><button className={`fv-btn fv-perigo${disable.isPending ? ' fv-carregando' : ''}`} form="dis-form">Desativar</button></>}>
        <form id="dis-form" onSubmit={(e) => { e.preventDefault(); disable.mutate(); }}>
          <p>Sua conta ficará protegida apenas pela senha.</p>
          <div className="fv-campo"><label htmlFor="d-pw">Confirme sua senha</label><input id="d-pw" type="password" required autoComplete="current-password" value={pwd} onChange={(e) => setPwd(e.target.value)} /></div>
        </form>
      </Dialog>
    </div>
  );
}
