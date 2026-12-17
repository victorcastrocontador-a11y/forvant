import IORedis, { Redis } from 'ioredis';
import { config } from '../config';

let shared: Redis | null = null;

/** Conexão compartilhada para comandos simples (contadores, locks, pub). */
export function redis(): Redis {
  if (!shared) shared = new IORedis(config().REDIS_URL, { maxRetriesPerRequest: null });
  return shared;
}

/** Nova conexão (BullMQ workers e subscribers precisam de conexões dedicadas). */
export function newRedis(): Redis {
  return new IORedis(config().REDIS_URL, { maxRetriesPerRequest: null });
}

export async function closeRedis() {
  if (shared) {
    await shared.quit().catch(() => undefined);
    shared = null;
  }
}
