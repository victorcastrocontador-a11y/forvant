import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';

let segredo;

export function iniciarAuth({ dataDir = process.env.DATA_DIR || './data', producao = process.env.NODE_ENV === 'production' } = {}) {
  if (process.env.JWT_SECRET) segredo = process.env.JWT_SECRET;
  else if (producao) throw new Error('JWT_SECRET é obrigatória em produção. Gere com: openssl rand -base64 48');
  else {
    fs.mkdirSync(dataDir, { recursive: true });
    const arq = path.join(dataDir, 'jwt.secret');
    if (!fs.existsSync(arq)) fs.writeFileSync(arq, crypto.randomBytes(48).toString('base64'), { mode: 0o600 });
    segredo = fs.readFileSync(arq, 'utf8').trim();
  }
}

export const hashSenha = (s) => bcrypt.hash(s, 10);
export const conferirSenha = (s, h) => bcrypt.compare(s, h);

export function emitirToken(u) {
  return jwt.sign({ uid: u.id, cid: u.conta_id, papel: u.papel }, segredo, { expiresIn: '12h' });
}

export const COOKIE = 'nfse_sessao';

export function opcoesCookie() {
  return { httpOnly: true, sameSite: 'lax', secure: process.env.COOKIE_SECURE === 'true' || process.env.NODE_ENV === 'production', maxAge: 12 * 3600 * 1000, path: '/' };
}

/** Middleware: exige sessão válida e confere no banco se usuário e conta continuam ativos. */
export function exigirLogin(pool) {
  return async (req, res, next) => {
    const bearer = req.headers.authorization?.startsWith('Bearer ') ? req.headers.authorization.slice(7) : null;
    const token = req.cookies?.[COOKIE] || bearer;
    if (!token) return res.status(401).json({ erro: 'Faça login para continuar' });
    let dados;
    try {
      dados = jwt.verify(token, segredo);
    } catch {
      return res.status(401).json({ erro: 'Sessão expirada, entre novamente' });
    }
    const { rows } = await pool.query(
      'SELECT u.id, u.nome, u.email, u.papel, u.conta_id, c.nome AS conta_nome FROM usuarios u JOIN contas c ON c.id = u.conta_id WHERE u.id = $1 AND u.ativo AND c.ativo',
      [dados.uid],
    );
    if (!rows[0]) return res.status(401).json({ erro: 'Usuário inativo' });
    req.usuario = rows[0];
    req.contaId = rows[0].conta_id;
    next();
  };
}

export function exigirAdmin(req, res, next) {
  if (req.usuario?.papel !== 'admin') return res.status(403).json({ erro: 'Apenas administradores podem fazer isso' });
  next();
}

/** Limite simples de tentativas de login por IP + e-mail (em memória). */
const tentativas = new Map();
export function limiteLogin(chave) {
  const agora = Date.now();
  const t = tentativas.get(chave) || { n: 0, desde: agora };
  if (agora - t.desde > 15 * 60 * 1000) {
    t.n = 0;
    t.desde = agora;
  }
  t.n++;
  tentativas.set(chave, t);
  return t.n <= 10;
}
export const limparLimite = (chave) => tentativas.delete(chave);
