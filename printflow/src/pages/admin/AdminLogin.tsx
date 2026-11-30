import { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { LogIn } from 'lucide-react';
import { attempt, ROLE_LABEL, useStore } from '../../store/StoreContext';
import { Button, Card, Field, Input, Select } from '../../components/ui';
import { Logo } from '../../components/ProductArt';
import { useToast } from '../../components/Toast';

/** Login simulado do backoffice. TODO(autenticação real): senha com hash, sessão httpOnly, MFA. */
export default function AdminLogin() {
  const { db, api } = useStore();
  const toast = useToast();
  const navigate = useNavigate();
  const loc = useLocation();
  const next = new URLSearchParams(loc.search).get('next') || '/admin';
  const [user, setUser] = useState(db.users.find((u) => u.active)?.id ?? '');
  const [pass, setPass] = useState('');
  if (db.adminLoggedIn) return <Navigate to={next} replace />;
  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-royal-800 via-royal-900 to-[#101b45] px-4">
      <Card className="w-full max-w-sm p-6">
        <div className="mb-5 flex justify-center"><Logo tagline="backoffice" /></div>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (attempt(() => api.adminLogin(user, pass), (m) => toast.error('Acesso negado', m))) navigate(next, { replace: true }); }}>
          <Field label="Usuário"><Select aria-label="Usuário" value={user} onChange={(e) => setUser(e.target.value)}>{db.users.filter((u) => u.active).map((u) => <option key={u.id} value={u.id}>{u.name} — {ROLE_LABEL[u.role]}</option>)}</Select></Field>
          <Field label="Senha" hint="Demonstração: demo"><Input type="password" aria-label="Senha" value={pass} onChange={(e) => setPass(e.target.value)} autoComplete="current-password" /></Field>
          <Button type="submit" className="w-full" icon={LogIn}>Entrar</Button>
        </form>
        {next !== '/admin' && <p className="mt-4 text-center text-xs text-ink-muted">Entre para acessar {next}</p>}
      </Card>
    </div>
  );
}
