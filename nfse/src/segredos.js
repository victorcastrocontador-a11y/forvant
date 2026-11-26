// Criptografia dos certificados e senhas guardados no banco (AES-256-GCM).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

let chave;

/**
 * A chave mestra vem de MASTER_KEY (32 bytes em base64). Sem ela, em desenvolvimento,
 * é criada uma em DATA_DIR/master.key. Em produção a variável é obrigatória:
 * se a chave se perder, os certificados guardados não podem mais ser lidos.
 */
export function iniciarSegredos({ dataDir = process.env.DATA_DIR || './data', producao = process.env.NODE_ENV === 'production' } = {}) {
  if (process.env.MASTER_KEY) {
    chave = Buffer.from(process.env.MASTER_KEY, 'base64');
  } else if (producao) {
    throw new Error('MASTER_KEY é obrigatória em produção. Gere com: openssl rand -base64 32');
  } else {
    fs.mkdirSync(dataDir, { recursive: true });
    const arq = path.join(dataDir, 'master.key');
    if (!fs.existsSync(arq)) fs.writeFileSync(arq, crypto.randomBytes(32).toString('base64'), { mode: 0o600 });
    chave = Buffer.from(fs.readFileSync(arq, 'utf8').trim(), 'base64');
  }
  if (chave.length !== 32) throw new Error('MASTER_KEY deve ter 32 bytes em base64');
}

export function cifrar(dados) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', chave, iv);
  const enc = Buffer.concat([c.update(Buffer.isBuffer(dados) ? dados : Buffer.from(String(dados), 'utf8')), c.final()]);
  return `v1:${iv.toString('base64')}:${c.getAuthTag().toString('base64')}:${enc.toString('base64')}`;
}

export function decifrar(texto, { comoTexto = false } = {}) {
  const [v, iv, tag, enc] = String(texto).split(':');
  if (v !== 'v1') throw new Error('Formato de segredo desconhecido');
  const d = crypto.createDecipheriv('aes-256-gcm', chave, Buffer.from(iv, 'base64'));
  d.setAuthTag(Buffer.from(tag, 'base64'));
  const buf = Buffer.concat([d.update(Buffer.from(enc, 'base64')), d.final()]);
  return comoTexto ? buf.toString('utf8') : buf;
}
