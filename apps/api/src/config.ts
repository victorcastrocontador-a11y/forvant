import { z } from 'zod';

const bool = z
  .union([z.boolean(), z.string()])
  .transform((v) => (typeof v === 'boolean' ? v : ['1', 'true', 'yes', 'sim'].includes(v.toLowerCase())));

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(4000),
  APP_URL: z.string().default('http://localhost:3000'),
  /** Origens extras aceitas no WebSocket (lista separada por vírgula). Normalmente vazio. */
  WS_EXTRA_ORIGINS: z.string().optional(),
  LOG_LEVEL: z.string().default('info'),
  DEFAULT_TIMEZONE: z.string().default('America/Sao_Paulo'),

  SESSION_SECRET: z.string().min(16).default('dev-session-secret-change-me'),
  APP_ENCRYPTION_KEY: z.string().default('ZGV2LWVuY3J5cHRpb24ta2V5LWNoYW5nZS1tZS0zMmI='),
  SESSION_IDLE_TIMEOUT_MINUTES: z.coerce.number().default(480),
  SESSION_ABSOLUTE_TIMEOUT_DAYS: z.coerce.number().default(7),
  COOKIE_SECURE: bool.optional(),
  TRUST_PROXY: bool.default(true),

  DATABASE_URL: z.string(),
  REDIS_URL: z.string().default('redis://localhost:6379'),

  STORAGE_DRIVER: z.enum(['s3', 'local']).default('local'),
  STORAGE_LOCAL_DIR: z.string().default('./storage'),
  S3_ENDPOINT: z.string().optional(),
  S3_REGION: z.string().default('us-east-1'),
  S3_BUCKET: z.string().default('forvant-atendimento'),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  S3_FORCE_PATH_STYLE: bool.default(true),
  FILE_URL_TTL_SECONDS: z.coerce.number().default(300),
  UPLOAD_MAX_MB: z.coerce.number().default(100),

  WHATSAPP_GRAPH_API_VERSION: z.string().default('v23.0'),
  WHATSAPP_GRAPH_BASE_URL: z.string().default('https://graph.facebook.com'),
  WHATSAPP_APP_SECRET: z.string().optional(),
  CHANNEL_PROVIDER_SANDBOX_ENABLED: bool.default(true),

  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().default(587),
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  MAIL_FROM: z.string().default('FORVANT Atendimento <nao-responda@localhost>'),

  RATE_LIMIT_LOGIN_PER_15MIN: z.coerce.number().default(10),
  WORKER_CONCURRENCY: z.coerce.number().default(8),
});

export type AppConfig = z.infer<typeof schema> & { isProd: boolean; cookieSecure: boolean; sandboxEnabled: boolean };

let cached: AppConfig | null = null;

export function config(): AppConfig {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    throw new Error('Configuração inválida: ' + parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
  }
  const c = parsed.data;
  const isProd = c.NODE_ENV === 'production';
  if (isProd) {
    const weak: string[] = [];
    if (c.SESSION_SECRET.startsWith('dev-')) weak.push('SESSION_SECRET');
    if (c.APP_ENCRYPTION_KEY === 'ZGV2LWVuY3J5cHRpb24ta2V5LWNoYW5nZS1tZS0zMmI=') weak.push('APP_ENCRYPTION_KEY');
    if (weak.length) throw new Error(`Defina valores próprios para: ${weak.join(', ')} (produção).`);
  }
  if (Buffer.from(c.APP_ENCRYPTION_KEY, 'base64').length !== 32) {
    throw new Error('APP_ENCRYPTION_KEY deve ter 32 bytes em base64 (openssl rand -base64 32).');
  }
  cached = {
    ...c,
    isProd,
    cookieSecure: c.COOKIE_SECURE ?? isProd,
    // o simulador nunca fica disponível em produção
    sandboxEnabled: c.CHANNEL_PROVIDER_SANDBOX_ENABLED && !isProd,
  };
  return cached;
}

export function resetConfigForTests() {
  cached = null;
}
