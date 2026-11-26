import { gzipSync, gunzipSync } from 'node:zlib';

export const soDigitos = (v) => String(v ?? '').replace(/\D/g, '');

export function cnpjValido(v) {
  const c = soDigitos(v);
  if (c.length !== 14 || /^(\d)\1+$/.test(c)) return false;
  const dv = (base) => {
    let soma = 0;
    let peso = base.length - 7;
    for (const n of base) {
      soma += Number(n) * peso--;
      if (peso < 2) peso = 9;
    }
    const r = soma % 11;
    return r < 2 ? 0 : 11 - r;
  };
  const d1 = dv(c.slice(0, 12));
  const d2 = dv(c.slice(0, 12) + d1);
  return c.endsWith(`${d1}${d2}`);
}

export function cpfValido(v) {
  const c = soDigitos(v);
  if (c.length !== 11 || /^(\d)\1+$/.test(c)) return false;
  const dv = (base) => {
    let soma = 0;
    for (let i = 0; i < base.length; i++) soma += Number(base[i]) * (base.length + 1 - i);
    const r = (soma * 10) % 11;
    return r === 10 ? 0 : r;
  };
  const d1 = dv(c.slice(0, 9));
  const d2 = dv(c.slice(0, 9) + d1);
  return c.endsWith(`${d1}${d2}`);
}

/** Identifica o documento: { tipo: 'CNPJ' | 'CPF', doc } ou null. */
export function documento(v) {
  const d = soDigitos(v);
  if (d.length === 14 && cnpjValido(d)) return { tipo: 'CNPJ', doc: d };
  if (d.length === 11 && cpfValido(d)) return { tipo: 'CPF', doc: d };
  return null;
}

const TROCAS = { '–': '-', '—': '-', '“': '"', '”': '"', '‘': "'", '’': "'", '…': '...', '•': '-', ' ': ' ' };

/**
 * Ajusta um texto ao tipo TSString do leiaute: apenas caracteres Latin-1,
 * sem espaços nas pontas e sem espaços repetidos.
 * Com quebraLinha, preserva quebras de linha (TSStringComQuebraDeLinha).
 */
export function textoXml(v, max, { quebraLinha = false } = {}) {
  let s = String(v ?? '').normalize('NFC');
  s = s.replace(/[–—“”‘’…• ]/g, (c) => TROCAS[c]);
  s = s.replace(/[^\n\x20-\xFF]/g, '');
  if (quebraLinha) {
    s = s.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  } else {
    s = s.replace(/\s+/g, ' ').trim();
  }
  if (max && s.length > max) s = s.slice(0, max).trim();
  return s;
}

export function escXml(v) {
  return String(v)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Converte para centavos inteiros, evitando erros de ponto flutuante. */
export function centavos(v) {
  if (v === null || v === undefined || v === '') return 0;
  if (typeof v === 'number') return Math.round(v * 100);
  const s = String(v).trim();
  const n = s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s;
  const num = Number(n);
  if (!Number.isFinite(num)) throw new Error(`Valor inválido: ${v}`);
  return Math.round(num * 100);
}

/** Formata centavos no padrão do leiaute (TSDec15V2): "0", "0.50", "1500.00". */
export function dec(cents) {
  if (!cents) return '0.00';
  const neg = cents < 0;
  const abs = Math.abs(cents);
  return `${neg ? '-' : ''}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

/** Percentual com 2 casas (TSDec1V2/TSDec2V2/TSDec3V2). */
export function pct(v) {
  const n = Number(String(v ?? 0).replace(',', '.'));
  if (!Number.isFinite(n) || n < 0) throw new Error(`Percentual inválido: ${v}`);
  return n.toFixed(2);
}

/**
 * Data/hora no formato exigido (AAAA-MM-DDThh:mm:ss-03:00), no horário de Brasília.
 * O Brasil não adota horário de verão desde 2019, então o fuso é fixo em -03:00.
 * Recuamos alguns segundos porque a Sefin rejeita DPS com data de emissão no futuro.
 */
export function dataHoraBrasilia(data = new Date(), recuoSegundos = 30) {
  const t = new Date(data.getTime() - recuoSegundos * 1000 - 3 * 3600 * 1000);
  return `${t.toISOString().slice(0, 19)}-03:00`;
}

export function dataBrasilia(data = new Date()) {
  return new Date(data.getTime() - 3 * 3600 * 1000).toISOString().slice(0, 10);
}

export const gzipB64 = (xml) => gzipSync(Buffer.from(xml, 'utf8')).toString('base64');
export const gunzipB64 = (b64) => gunzipSync(Buffer.from(b64, 'base64')).toString('utf8');

/** Lê o conteúdo de uma tag simples (primeira ocorrência), sem namespace. */
export function tag(xml, nome) {
  const m = new RegExp(`<(?:\\w+:)?${nome}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${nome}>`).exec(xml || '');
  return m ? m[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&') : null;
}
