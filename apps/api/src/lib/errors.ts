// Typed application errors and the Fastify error handler that maps them (and Zod, Graph
// and TypeSafe failures) to the ApiError contract without leaking internals.

import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { ApiError, ErrorCode } from '#contracts';
import { MailboxError } from '#mailbox';

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly statusCode: number;
  readonly retryAfterSeconds: number | undefined;

  constructor(
    code: ErrorCode,
    statusCode: number,
    message: string,
    options: { retryAfterSeconds?: number } = {},
  ) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.statusCode = statusCode;
    this.retryAfterSeconds = options.retryAfterSeconds;
  }
}

function send(
  reply: FastifyReply,
  status: number,
  code: ErrorCode,
  message: string,
  retryAfterSeconds?: number,
): FastifyReply {
  const body: ApiError = { error: { code, message } };
  if (retryAfterSeconds !== undefined) {
    body.error.retryAfterSeconds = retryAfterSeconds;
    reply.header('retry-after', String(retryAfterSeconds));
  }
  return reply.code(status).send(body);
}

function statusOf(error: unknown): number | undefined {
  const status = (error as { statusCode?: unknown } | null)?.statusCode;
  return typeof status === 'number' ? status : undefined;
}

export function errorHandler(error: unknown, request: FastifyRequest, reply: FastifyReply) {
  if (error instanceof AppError) {
    return send(reply, error.statusCode, error.code, error.message, error.retryAfterSeconds);
  }
  if (error instanceof MailboxError) {
    return error.code === 'graph_error'
      ? send(reply, 502, 'graph_error', error.message)
      : send(reply, 501, 'internal_error', error.message);
  }
  if (error instanceof z.ZodError) {
    // Field paths only; issue messages can echo parts of the input.
    const fields = [...new Set(error.issues.map((issue) => issue.path.join('.') || 'body'))];
    return send(reply, 400, 'bad_request', `Invalid request: ${fields.join(', ')}`);
  }
  const status = statusOf(error);
  if (status === 429) return send(reply, 429, 'rate_limited', 'Too many requests');
  if (status === 413) return send(reply, 413, 'bad_request', 'Request body is too large');
  if (status !== undefined && status >= 400 && status < 500) {
    return send(reply, status, 'bad_request', 'Invalid request');
  }
  // Log the error's type only: messages from Graph or TypeSafe could quote mail content.
  const { name, code } = (error ?? {}) as { name?: unknown; code?: unknown };
  request.log.error({ errName: name, errCode: code }, 'unhandled error');
  return send(reply, 500, 'internal_error', 'Something went wrong');
}

export function notFoundHandler(_request: FastifyRequest, reply: FastifyReply) {
  return send(reply, 404, 'not_found', 'Not found');
}
