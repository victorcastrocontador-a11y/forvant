import { PipeTransform } from '@nestjs/common';
import { z, ZodTypeAny } from 'zod';

export class ZodPipe<T extends ZodTypeAny> implements PipeTransform {
  constructor(private readonly schema: T) {}
  transform(value: unknown): z.infer<T> {
    return this.schema.parse(value);
  }
}
export const zp = <T extends ZodTypeAny>(s: T) => new ZodPipe(s);

export const uuid = z.string().uuid();
export const optStr = z.string().trim().max(5000).optional().nullable().transform((v) => (v ? v : null));
export const digits = (v?: string | null) => (v ? v.replace(/\D/g, '') : v);
