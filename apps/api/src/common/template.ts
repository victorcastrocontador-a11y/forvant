/** Renderização de variáveis {{grupo.campo}} em mensagens automáticas e respostas rápidas. */
export interface TemplateVars {
  cliente?: { nome?: string | null; primeiro_nome?: string | null; telefone?: string | null };
  empresa?: { razao_social?: string | null; nome_fantasia?: string | null; cnpj?: string | null; nome?: string | null };
  atendente?: { nome?: string | null; departamento?: string | null };
  departamento?: string | null;
  protocolo?: string | null;
  data?: string | null;
  hora?: string | null;
  prazo?: string | null;
  organizacao?: { nome?: string | null };
  [k: string]: unknown;
}

export const TEMPLATE_VARIABLES = [
  '{{cliente.nome}}', '{{cliente.primeiro_nome}}', '{{cliente.telefone}}',
  '{{empresa.nome}}', '{{empresa.razao_social}}', '{{empresa.nome_fantasia}}', '{{empresa.cnpj}}',
  '{{atendente.nome}}', '{{atendente.departamento}}', '{{departamento}}',
  '{{protocolo}}', '{{data}}', '{{hora}}', '{{prazo}}', '{{organizacao.nome}}',
];

export function render(template: string, vars: TemplateVars): { text: string; missing: string[] } {
  const missing: string[] = [];
  const text = template.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, path: string) => {
    let v: unknown = vars;
    for (const k of path.split('.')) v = v && typeof v === 'object' ? (v as Record<string, unknown>)[k] : undefined;
    if (v === undefined || v === null || v === '') {
      missing.push(path);
      return '';
    }
    return String(v);
  });
  return { text: text.replace(/\n{3,}/g, '\n\n').trim(), missing };
}

export function formatDateBR(d: Date | null | undefined, tz: string, withTime = false) {
  if (!d) return '';
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: tz,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  }).format(d);
}

export const firstName = (name?: string | null) => (name ? name.trim().split(/\s+/)[0] : '');
