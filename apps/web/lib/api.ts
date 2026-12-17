/** Cliente HTTP da API. Sessão por cookie httpOnly; cabeçalho anti-CSRF em toda requisição. */

export class ApiError extends Error {
  constructor(public status: number, message: string, public code?: string, public body?: any) {
    super(message);
  }
}

type Opts = { method?: string; body?: unknown; form?: FormData; query?: Record<string, string | number | boolean | undefined | null>; signal?: AbortSignal };

export function qs(query?: Opts['query']) {
  if (!query) return '';
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
}

let onUnauthorized: ((code?: string) => void) | null = null;
export function setUnauthorizedHandler(fn: (code?: string) => void) {
  onUnauthorized = fn;
}

export async function api<T = any>(path: string, opts: Opts = {}): Promise<T> {
  const headers: Record<string, string> = { 'X-Requested-With': 'fvt', Accept: 'application/json' };
  let body: BodyInit | undefined;
  if (opts.form) body = opts.form;
  else if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.body);
  }
  const res = await fetch(`/api/v1${path}${qs(opts.query)}`, { method: opts.method ?? (body ? 'POST' : 'GET'), headers, body, credentials: 'same-origin', signal: opts.signal, cache: 'no-store' });
  if (res.status === 204) return undefined as T;
  const ct = res.headers.get('content-type') ?? '';
  const data = ct.includes('json') ? await res.json().catch(() => null) : await res.text();
  if (!res.ok) {
    const msg = (data && typeof data === 'object' && (data.detail || data.title)) || 'Não foi possível concluir a operação.';
    const code = data && typeof data === 'object' ? data.code : undefined;
    if (res.status === 401 && onUnauthorized && !path.startsWith('/auth/login') && !path.startsWith('/auth/2fa/verify')) onUnauthorized(code);
    throw new ApiError(res.status, msg, code, data);
  }
  return data as T;
}

export const get = <T = any>(path: string, query?: Opts['query']) => api<T>(path, { query });
export const post = <T = any>(path: string, body?: unknown) => api<T>(path, { method: 'POST', body: body ?? {} });
export const put = <T = any>(path: string, body?: unknown) => api<T>(path, { method: 'PUT', body: body ?? {} });
export const patch = <T = any>(path: string, body?: unknown) => api<T>(path, { method: 'PATCH', body: body ?? {} });
export const del = <T = any>(path: string) => api<T>(path, { method: 'DELETE' });

export function errorMessage(e: unknown) {
  if (e instanceof ApiError) {
    const errs = e.body?.errors as { field: string; message: string }[] | undefined;
    if (errs?.length) return errs.map((x) => (x.field ? `${fieldLabel(x.field)}: ${x.message}` : x.message)).join(' · ');
    return e.message;
  }
  return 'Falha de comunicação com o servidor. Verifique sua conexão.';
}

const FIELD_LABELS: Record<string, string> = {
  name: 'Nome', fullName: 'Nome completo', displayName: 'Nome de exibição', email: 'E-mail', cpf: 'CPF', cnpj: 'CNPJ', legalName: 'Razão social',
  body: 'Mensagem', reason: 'Motivo', shortcut: 'Atalho', title: 'Título', code: 'Código', password: 'Senha', next: 'Nova senha', phones: 'Telefones',
};
function fieldLabel(f: string) {
  return FIELD_LABELS[f] ?? FIELD_LABELS[f.split('.')[0]] ?? f;
}
