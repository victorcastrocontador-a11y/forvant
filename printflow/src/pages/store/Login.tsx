import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { LogIn, UserPlus } from 'lucide-react';
import { useStore } from '../../store/StoreContext';
import { Breadcrumbs, Button, Card, Field, Input, Modal, Tabs } from '../../components/ui';
import { useToast } from '../../components/Toast';
import { Logo } from '../../components/ProductArt';
import { maskPhone, onlyDigits } from '../../lib/format';

/**
 * Login e cadastro simulados.
 * TODO(autenticação real): substituir por provedor de identidade (Auth0, Cognito, Supabase Auth,
 * ou backend próprio com senha em hash bcrypt/argon2 + JWT/sessão httpOnly).
 */
export default function Login() {
  const { db, api } = useStore();
  const toast = useToast();
  const navigate = useNavigate();
  const [tab, setTab] = useState<'login' | 'cadastro'>('login');
  const [forgot, setForgot] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [resetSent, setResetSent] = useState(false);
  const [email, setEmail] = useState('');
  const [pass, setPass] = useState('');
  const [reg, setReg] = useState({ name: '', email: '', phone: '', city: '', pass: '' });
  const [err, setErr] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);

  const doLogin = (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !pass) return setErr({ login: 'Preencha e-mail e senha.' });
    setLoading(true);
    setTimeout(() => {
      const c = api.loginCustomer(email);
      setLoading(false);
      if (!c) return setErr({ login: 'E-mail não encontrado. Use um dos e-mails de demonstração abaixo ou crie uma conta.' });
      toast.success(`Bem-vindo(a), ${c.name.split(' ')[0]}!`);
      navigate('/minha-conta');
    }, 500);
  };

  const doRegister = (e: React.FormEvent) => {
    e.preventDefault();
    const er: Record<string, string> = {};
    if (reg.name.trim().length < 3) er.name = 'Informe seu nome.';
    if (!/^\S+@\S+\.\S+$/.test(reg.email)) er.email = 'E-mail inválido.';
    else if (db.customers.some((c) => c.email.toLowerCase() === reg.email.toLowerCase())) er.email = 'E-mail já cadastrado. Faça login.';
    if (onlyDigits(reg.phone).length < 10) er.phone = 'Telefone inválido.';
    if (!reg.city.trim()) er.city = 'Informe a cidade.';
    if (reg.pass.length < 6) er.pass = 'Mínimo de 6 caracteres.';
    setErr(er);
    if (Object.keys(er).length) return;
    api.registerCustomer(reg);
    toast.success('Conta criada com sucesso!');
    navigate('/minha-conta');
  };

  return (
    <div className="mx-auto max-w-md px-4 py-10">
      <Breadcrumbs items={[{ label: 'Entrar' }]} />
      <Card className="p-6 sm:p-8">
        <div className="mb-6 flex justify-center"><Logo /></div>
        <Tabs tabs={[{ id: 'login', label: 'Entrar' }, { id: 'cadastro', label: 'Criar conta' }]} value={tab} onChange={(t) => { setTab(t); setErr({}); }} />
        {tab === 'login' ? (
          <form onSubmit={doLogin} className="mt-6 space-y-4">
            <Field label="E-mail"><Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" /></Field>
            <Field label="Senha"><Input type="password" value={pass} onChange={(e) => setPass(e.target.value)} autoComplete="current-password" /></Field>
            {err.login && <p className="text-sm text-rose-600">{err.login}</p>}
            <button type="button" onClick={() => { setForgot(true); setResetSent(false); setResetEmail(email); }} className="text-sm font-semibold text-royal-600 hover:underline">Esqueci minha senha</button>
            <Button type="submit" className="w-full" size="lg" icon={LogIn} loading={loading}>Entrar</Button>
            <div className="rounded-xl bg-slate-50 p-3 text-xs text-ink-soft">
              <p className="font-semibold text-ink">Contas de demonstração (qualquer senha):</p>
              {db.customers.slice(0, 3).map((c) => (
                <button type="button" key={c.id} onClick={() => { setEmail(c.email); setPass('demo123'); }} className="mt-1 block text-royal-600 hover:underline">{c.email}</button>
              ))}
            </div>
          </form>
        ) : (
          <form onSubmit={doRegister} className="mt-6 space-y-4">
            <Field label="Nome completo" required error={err.name}><Input value={reg.name} onChange={(e) => setReg({ ...reg, name: e.target.value })} invalid={!!err.name} /></Field>
            <Field label="E-mail" required error={err.email}><Input type="email" value={reg.email} onChange={(e) => setReg({ ...reg, email: e.target.value })} invalid={!!err.email} /></Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="WhatsApp" required error={err.phone}><Input value={reg.phone} onChange={(e) => setReg({ ...reg, phone: maskPhone(e.target.value) })} invalid={!!err.phone} /></Field>
              <Field label="Cidade" required error={err.city}><Input value={reg.city} onChange={(e) => setReg({ ...reg, city: e.target.value })} invalid={!!err.city} /></Field>
            </div>
            <Field label="Senha" required error={err.pass}><Input type="password" value={reg.pass} onChange={(e) => setReg({ ...reg, pass: e.target.value })} invalid={!!err.pass} /></Field>
            <Button type="submit" className="w-full" size="lg" variant="gradient" icon={UserPlus}>Criar conta</Button>
          </form>
        )}
      </Card>
      <Modal open={forgot} onClose={() => setForgot(false)} size="sm" title="Recuperar acesso" subtitle="Enviaremos um link para criar uma nova senha." footer={resetSent ? <Button onClick={() => setForgot(false)}>Fechar</Button> : <><Button variant="outline" onClick={() => setForgot(false)}>Cancelar</Button><Button onClick={() => { if (!/^\S+@\S+\.\S+$/.test(resetEmail)) return toast.error('Informe um e-mail válido'); api.requestPasswordReset(resetEmail); setResetSent(true); }}>Enviar link</Button></>}>
        {resetSent ? (
          <p className="text-sm text-ink-soft">Se <b>{resetEmail}</b> estiver cadastrado, você receberá um link válido por 30 minutos. <span className="text-ink-muted">(Envio simulado nesta demo.)</span></p>
        ) : (
          <Field label="E-mail da conta"><Input type="email" value={resetEmail} onChange={(e) => setResetEmail(e.target.value)} autoFocus /></Field>
        )}
      </Modal>
    </div>
  );
}
