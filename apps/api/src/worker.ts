import 'reflect-metadata';
import { ConsoleLogger, Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { UnrecoverableError, Worker } from 'bullmq';
import { WorkerModule } from './app.module';
import { config } from './config';
import { newRedis } from './infra/redis';
import { QUEUES, QueuesService } from './infra/queues.service';
import { ProviderError } from './modules/channels/provider';
import { JobsProcessor } from './modules/jobs/jobs.processor';

/** Processo worker: consome as filas BullMQ (entrada, envio, mídia, manutenção). */
async function bootstrap() {
  const c = config();
  const app = await NestFactory.createApplicationContext(WorkerModule, { logger: new ConsoleLogger({ json: c.isProd, prefix: 'forvant-worker' }) });
  app.enableShutdownHooks();
  const processor = app.get(JobsProcessor);
  const queues = app.get(QueuesService);
  const log = new Logger('Worker');

  const workers = QUEUES.map(
    (name) =>
      new Worker(
        name,
        async (job) => {
          const final = job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
          try {
            return await processor.handle(name, job.name, job.data, final);
          } catch (e) {
            if (e instanceof ProviderError && !e.retryable) throw new UnrecoverableError(e.message);
            throw e;
          }
        },
        { connection: newRedis(), concurrency: name === 'maintenance' ? 1 : c.WORKER_CONCURRENCY },
      ),
  );
  for (const w of workers) {
    w.on('failed', (job, err) => log.warn(`[${w.name}] job ${job?.id} falhou (tentativa ${job?.attemptsMade}): ${err.message}`));
    w.on('error', (err) => log.error(`[${w.name}] ${err.message}`));
  }

  // tarefas agendadas
  const m = queues.queue('maintenance');
  await m.upsertJobScheduler('every-minute', { every: 60_000 }, { name: 'minute' });
  await m.upsertJobScheduler('daily-retention', { pattern: '0 30 3 * * *', tz: c.DEFAULT_TIMEZONE }, { name: 'retention' });
  log.log(`Worker ativo: ${QUEUES.join(', ')}`);

  const stop = async () => {
    await Promise.all(workers.map((w) => w.close()));
    await app.close();
    process.exit(0);
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}

bootstrap();
