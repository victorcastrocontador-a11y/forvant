import { GetObjectCommand, HeadBucketCommand, CreateBucketCommand, S3Client, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { Upload } from '@aws-sdk/lib-storage';
import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, rm, stat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { PassThrough, Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { config } from '../config';

export interface StoredObject {
  key: string;
  size: number;
  sha256: string;
}

/** Armazenamento privado de arquivos: S3 compatível (produção) ou disco local (desenvolvimento/testes). */
@Injectable()
export class StorageService implements OnModuleInit {
  private readonly log = new Logger('Storage');
  private s3?: S3Client;

  async onModuleInit() {
    const c = config();
    if (c.STORAGE_DRIVER !== 's3') return;
    this.s3 = new S3Client({
      endpoint: c.S3_ENDPOINT,
      region: c.S3_REGION,
      forcePathStyle: c.S3_FORCE_PATH_STYLE,
      credentials: c.S3_ACCESS_KEY_ID ? { accessKeyId: c.S3_ACCESS_KEY_ID, secretAccessKey: c.S3_SECRET_ACCESS_KEY ?? '' } : undefined,
    });
    try {
      await this.s3.send(new HeadBucketCommand({ Bucket: c.S3_BUCKET }));
    } catch {
      try {
        await this.s3.send(new CreateBucketCommand({ Bucket: c.S3_BUCKET }));
        this.log.log(`Bucket ${c.S3_BUCKET} criado.`);
      } catch (e) {
        this.log.error(`Bucket ${c.S3_BUCKET} indisponível: ${(e as Error).message}`);
      }
    }
  }

  private localPath(key: string) {
    const base = resolve(config().STORAGE_LOCAL_DIR);
    const p = resolve(join(base, key));
    if (!p.startsWith(base)) throw new Error('Caminho inválido');
    return p;
  }

  /** Grava um stream calculando tamanho e SHA-256 sem carregar tudo em memória. */
  async put(key: string, body: Readable | Buffer, contentType: string, maxBytes?: number): Promise<StoredObject> {
    const source = Buffer.isBuffer(body) ? Readable.from(body) : body;
    const hash = createHash('sha256');
    let size = 0;
    const meter = new PassThrough();
    source.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (maxBytes && size > maxBytes) source.destroy(new Error('Arquivo excede o tamanho máximo permitido.'));
      hash.update(chunk);
    });
    source.on('error', (e) => meter.destroy(e));
    source.pipe(meter);

    if (this.s3) {
      await new Upload({
        client: this.s3,
        params: { Bucket: config().S3_BUCKET, Key: key, Body: meter, ContentType: contentType, ServerSideEncryption: undefined },
      }).done();
    } else {
      const p = this.localPath(key);
      await mkdir(dirname(p), { recursive: true });
      await pipeline(meter, createWriteStream(p));
    }
    return { key, size, sha256: hash.digest('hex') };
  }

  async get(key: string): Promise<Readable> {
    if (this.s3) {
      const r = await this.s3.send(new GetObjectCommand({ Bucket: config().S3_BUCKET, Key: key }));
      return r.Body as Readable;
    }
    const p = this.localPath(key);
    await stat(p);
    return createReadStream(p);
  }

  async getBuffer(key: string): Promise<Buffer> {
    const chunks: Buffer[] = [];
    for await (const c of await this.get(key)) chunks.push(Buffer.from(c));
    return Buffer.concat(chunks);
  }

  async remove(key: string) {
    if (this.s3) await this.s3.send(new DeleteObjectCommand({ Bucket: config().S3_BUCKET, Key: key }));
    else await rm(this.localPath(key), { force: true });
  }

  async healthy(): Promise<boolean> {
    if (!this.s3) return true;
    try {
      await this.s3.send(new HeadBucketCommand({ Bucket: config().S3_BUCKET }));
      return true;
    } catch {
      return false;
    }
  }
}
