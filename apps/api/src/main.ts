import 'reflect-metadata';
import { ConsoleLogger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { randomUUID } from 'node:crypto';
import { AppModule } from './app.module';
import { config } from './config';
import { RedisIoAdapter } from './infra/redis-io.adapter';

async function bootstrap() {
  const c = config();
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    rawBody: true, // necessário para validar a assinatura dos webhooks
    logger: new ConsoleLogger({ json: c.isProd, prefix: 'forvant-api' }),
  });
  if (c.TRUST_PROXY) app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(helmet({ contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } }, crossOriginResourcePolicy: { policy: 'same-origin' } }));
  app.use((req: any, res: any, next: () => void) => {
    req.id = (req.headers['x-request-id'] as string) || randomUUID();
    res.setHeader('X-Request-Id', req.id);
    next();
  });
  app.useBodyParser('json', { limit: '10mb' });
  app.setGlobalPrefix('api/v1', { exclude: [] });
  app.useWebSocketAdapter(new RedisIoAdapter(app));
  app.enableShutdownHooks();

  if (!c.isProd) {
    const doc = SwaggerModule.createDocument(app, new DocumentBuilder().setTitle('FORVANT Atendimento API').setVersion('1.0').addCookieAuth('fvt_session').build());
    SwaggerModule.setup('api/docs', app, doc);
  }
  await app.listen(c.PORT, '0.0.0.0');
  new ConsoleLogger('forvant-api').log(`API ouvindo na porta ${c.PORT} (${c.NODE_ENV})`);
}

bootstrap();
