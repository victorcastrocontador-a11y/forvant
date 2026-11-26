import pg from 'pg';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// NUMERIC e BIGINT chegam como string; convertemos para número (valores monetários cabem com folga).
pg.types.setTypeParser(1700, (v) => (v === null ? null : Number(v)));
pg.types.setTypeParser(20, (v) => (v === null ? null : Number(v)));
// DATE como texto AAAA-MM-DD, sem conversão de fuso.
pg.types.setTypeParser(1082, (v) => v);

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'migracoes');

export function criarPool(connectionString = process.env.DATABASE_URL) {
  if (!connectionString) throw new Error('Defina DATABASE_URL (ex.: postgres://usuario:senha@localhost:5432/nfse)');
  return new pg.Pool({ connectionString, max: Number(process.env.DB_POOL || 10) });
}

export async function migrar(pool) {
  await pool.query('CREATE TABLE IF NOT EXISTS migracoes (nome TEXT PRIMARY KEY, aplicada_em TIMESTAMPTZ NOT NULL DEFAULT now())');
  const feitas = new Set((await pool.query('SELECT nome FROM migracoes')).rows.map((r) => r.nome));
  for (const arq of fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    if (feitas.has(arq)) continue;
    const cli = await pool.connect();
    try {
      await cli.query('BEGIN');
      await cli.query(fs.readFileSync(path.join(dir, arq), 'utf8'));
      await cli.query('INSERT INTO migracoes (nome) VALUES ($1)', [arq]);
      await cli.query('COMMIT');
    } catch (e) {
      await cli.query('ROLLBACK');
      throw new Error(`Falha na migração ${arq}: ${e.message}`);
    } finally {
      cli.release();
    }
  }
}

export async function transacao(pool, fn) {
  const cli = await pool.connect();
  try {
    await cli.query('BEGIN');
    const r = await fn(cli);
    await cli.query('COMMIT');
    return r;
  } catch (e) {
    await cli.query('ROLLBACK');
    throw e;
  } finally {
    cli.release();
  }
}
