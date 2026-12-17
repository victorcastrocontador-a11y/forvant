import { Icon } from './Icon';

/** Regras de senha da API (assertStrongPassword): mínimo 12 caracteres com letras e números. */
export function PasswordRules({ value }: { value: string }) {
  const rules = [
    { ok: value.length >= 12, label: 'Pelo menos 12 caracteres' },
    { ok: /[a-zA-Z]/.test(value) && /\d/.test(value), label: 'Letras e números' },
  ];
  return (
    <ul className="at-regras">
      {rules.map((r) => (
        <li key={r.label} className={r.ok ? 'at-ok' : ''}><Icon name={r.ok ? 'x-check' : 'info'} />{r.label}</li>
      ))}
    </ul>
  );
}
