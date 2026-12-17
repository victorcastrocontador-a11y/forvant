import { execSync } from 'node:child_process';

/** Aplica ao banco de testes as migrations versionadas. */
export default function setup() {
  const url = process.env.DATABASE_URL_TEST ?? 'postgresql://postgres@localhost:5432/forvant_ci?host=/tmp';
  execSync('npx prisma migrate deploy', { env: { ...process.env, DATABASE_URL: url }, stdio: 'pipe' });
}
