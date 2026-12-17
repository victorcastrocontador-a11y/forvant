import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Request, Response } from 'express';
import { ZodError } from 'zod';

export class AppError extends HttpException {
  constructor(status: number, message: string, public readonly code?: string, public readonly extra?: unknown) {
    super({ message, code }, status);
  }
}
export const notFound = (what = 'Registro') => new AppError(404, `${what} não encontrado.`, 'not_found');
export const forbidden = (msg = 'Você não tem permissão para esta ação.') => new AppError(403, msg, 'forbidden');
export const conflict = (msg: string, code = 'conflict') => new AppError(409, msg, code);
export const badRequest = (msg: string, code = 'bad_request') => new AppError(400, msg, code);

/** Respostas de erro no formato RFC 9457 (problem+json). */
@Catch()
export class ProblemFilter implements ExceptionFilter {
  private readonly log = new Logger('Erro');

  catch(err: unknown, host: ArgumentsHost) {
    if (host.getType() !== 'http') throw err;
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<Request & { id?: string }>();
    let status = 500;
    let detail = 'Erro interno. Tente novamente.';
    let code: string | undefined;
    let errors: { field: string; message: string }[] | undefined;

    if (err instanceof ZodError) {
      status = 400;
      detail = 'Dados inválidos.';
      code = 'validation';
      errors = err.issues.map((i) => ({ field: i.path.join('.'), message: i.message }));
    } else if (err instanceof HttpException) {
      status = err.getStatus();
      const r = err.getResponse() as { message?: string | string[]; code?: string } | string;
      detail = typeof r === 'string' ? r : Array.isArray(r.message) ? r.message.join('; ') : (r.message ?? err.message);
      code = typeof r === 'string' ? undefined : r.code;
    } else if (err instanceof Prisma.PrismaClientKnownRequestError) {
      if (err.code === 'P2002') {
        status = 409;
        detail = 'Já existe um registro com estes dados.';
        code = 'duplicate';
      } else if (err.code === 'P2025') {
        status = 404;
        detail = 'Registro não encontrado.';
        code = 'not_found';
      }
    }
    if (status >= 500) this.log.error(err instanceof Error ? err.stack : String(err));
    res
      .status(status)
      .type('application/problem+json')
      .json({ type: 'about:blank', title: HttpStatus[status] ?? 'Error', status, detail, code, errors, requestId: req.id });
  }
}
