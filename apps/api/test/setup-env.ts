import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.NODE_ENV = 'test';
process.env.QUEUE_INLINE = '1';
process.env.DATABASE_URL = process.env.DATABASE_URL_TEST ?? 'postgresql://postgres@localhost:5432/forvant_ci?host=/tmp';
process.env.REDIS_URL = process.env.REDIS_URL ?? 'redis://localhost:6379/15';
process.env.STORAGE_DRIVER = 'local';
process.env.STORAGE_LOCAL_DIR = mkdtempSync(join(tmpdir(), 'fvt-storage-'));
process.env.CHANNEL_PROVIDER_SANDBOX_ENABLED = 'true';
process.env.WHATSAPP_APP_SECRET = 'test-app-secret';
process.env.RATE_LIMIT_LOGIN_PER_15MIN = '1000';
