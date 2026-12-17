import argon2 from 'argon2';
import { randomBytes } from 'node:crypto';
import { badRequest } from './errors';

// parâmetros recomendados pela OWASP para Argon2id
const OPTS = { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

export const hashPassword = (pw: string) => argon2.hash(pw, OPTS);
export const verifyPassword = async (hash: string, pw: string) => {
  try {
    return await argon2.verify(hash, pw);
  } catch {
    return false;
  }
};

export function assertStrongPassword(pw: string) {
  if (!pw || pw.length < 12) throw badRequest('A senha deve ter pelo menos 12 caracteres.', 'weak_password');
  if (!/[a-zA-Z]/.test(pw) || !/\d/.test(pw)) throw badRequest('A senha deve conter letras e números.', 'weak_password');
  if (/^(.)\1+$/.test(pw)) throw badRequest('Senha muito fraca.', 'weak_password');
}

/** Senha temporária forte para convites / redefinição pelo administrador. */
export function temporaryPassword() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const bytes = randomBytes(16);
  let s = '';
  for (const b of bytes) s += alphabet[b % alphabet.length];
  return s.slice(0, 8) + '-' + s.slice(8, 14) + '7';
}
