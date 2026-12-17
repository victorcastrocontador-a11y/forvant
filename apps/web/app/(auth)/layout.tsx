export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="fv-entrada at-entrada">
      <main className="fv-entrada-caixa">
        <div className="fv-entrada-logo"><img src="/forvant-ui/img/forvant-logo.png" alt="Forvant" /></div>
        <div className="fv-entrada-cartao">{children}</div>
        <p className="fv-entrada-rodape">Forvant Atendimento · acesso restrito à equipe</p>
      </main>
    </div>
  );
}
