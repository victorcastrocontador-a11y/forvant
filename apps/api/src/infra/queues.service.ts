import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { JobsOptions, Queue } from 'bullmq';
import { newRedis } from './redis';

export const QUEUES = ['inbound', 'outbound', 'media', 'maintenance'] as const;
export type QueueName = (typeof QUEUES)[number];

export type JobHandler = (queue: QueueName, name: string, data: any) => Promise<unknown>;

const DEFAULTS: Record<QueueName, JobsOptions> = {
  inbound: { attempts: 8, backoff: { type: 'exponential', delay: 2000 }, removeOnComplete: 1000, removeOnFail: 5000 },
  outbound: { attempts: 5, backoff: { type: 'exponential', delay: 3000 }, removeOnComplete: 1000, removeOnFail: 5000 },
  media: { attempts: 5, backoff: { type: 'exponential', delay: 5000 }, removeOnComplete: 1000, removeOnFail: 5000 },
  maintenance: { attempts: 1, removeOnComplete: 100, removeOnFail: 500 },
};

/**
 * Produtor de jobs (BullMQ). Com QUEUE_INLINE=1 (testes), os jobs ficam numa lista em memória
 * e são executados por drain(), tornando os testes determinísticos.
 */
@Injectable()
export class QueuesService implements OnModuleDestroy {
  private readonly log = new Logger('Filas');
  private readonly queues = new Map<QueueName, Queue>();
  readonly inline = process.env.QUEUE_INLINE === '1';
  private pending: { queue: QueueName; name: string; data: any; jobId?: string }[] = [];
  private seen = new Set<string>();

  queue(name: QueueName): Queue {
    let q = this.queues.get(name);
    if (!q) {
      q = new Queue(name, { connection: newRedis(), defaultJobOptions: DEFAULTS[name] });
      this.queues.set(name, q);
    }
    return q;
  }

  async add(queue: QueueName, name: string, data: any, opts: JobsOptions = {}) {
    if (this.inline) {
      if (opts.jobId) {
        if (this.seen.has(`${queue}:${opts.jobId}`)) return;
        this.seen.add(`${queue}:${opts.jobId}`);
      }
      this.pending.push({ queue, name, data, jobId: opts.jobId });
      return;
    }
    try {
      await this.queue(queue).add(name, data, opts);
    } catch (e) {
      // a gravação no banco já ocorreu; o job de manutenção reprocessa pendências
      this.log.error(`Falha ao enfileirar ${queue}/${name}: ${(e as Error).message}`);
    }
  }

  /** Somente testes: executa jobs pendentes (inclusive os gerados durante a execução). */
  async drain(handler: JobHandler, filter?: (q: QueueName) => boolean) {
    let guard = 0;
    for (;;) {
      const idx = this.pending.findIndex((j) => !filter || filter(j.queue));
      if (idx < 0) return;
      const [job] = this.pending.splice(idx, 1);
      await handler(job.queue, job.name, job.data);
      if (++guard > 10000) throw new Error('drain: loop');
    }
  }

  pendingJobs() {
    return [...this.pending];
  }
  clearPending() {
    this.pending = [];
    this.seen.clear();
  }

  async counts() {
    const out: Record<string, unknown> = {};
    for (const q of QUEUES) out[q] = await this.queue(q).getJobCounts('waiting', 'active', 'delayed', 'failed', 'completed');
    return out;
  }

  async onModuleDestroy() {
    await Promise.all([...this.queues.values()].map((q) => q.close().catch(() => undefined)));
  }
}
