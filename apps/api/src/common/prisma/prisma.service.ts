import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';

import {
  AuditCoverageScope,
  shouldEnableSafetyNet,
  wrapTransactionForAudit,
} from './audit-coverage';
import { withoutDeleted } from './soft-delete';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly auditSafetyNet = shouldEnableSafetyNet(process.env.NODE_ENV);

  /**
   * The client without the soft-delete filter. Only for code whose job is the
   * deleted rows: the sync feed's tombstones, and telling a retried create that
   * its row has since been deleted.
   */
  readonly withDeleted: Prisma.TransactionClient;

  constructor() {
    super();
    this.withDeleted = this;
    // Everything injected as PrismaService sees live rows only.
    return withoutDeleted(this);
  }

  async onModuleInit() {
    await this.$connect();
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }

  /**
   * Dev/CI audit safety net (ADR-0004): for interactive transactions, every
   * mutation on an audited model must be accompanied by an AuditEvent write in
   * the same transaction. A violation throws (rolling the tx back) so forgotten
   * `auditService.track` call sites surface immediately. Disabled in production
   * and for the array (batch) form, which is read-only in this codebase.
   */
  $transaction<P extends Prisma.PrismaPromise<unknown>[]>(
    arg: [...P],
    options?: { isolationLevel?: Prisma.TransactionIsolationLevel },
  ): Promise<{
    [K in keyof P]: P[K] extends Prisma.PrismaPromise<infer T> ? T : never;
  }>;
  $transaction<R>(
    fn: (tx: Prisma.TransactionClient) => Promise<R>,
    options?: {
      maxWait?: number;
      timeout?: number;
      isolationLevel?: Prisma.TransactionIsolationLevel;
    },
  ): Promise<R>;
  $transaction(arg: unknown, options?: unknown): Promise<unknown> {
    if (typeof arg !== 'function') {
      return super.$transaction(arg as never, options as never);
    }

    const fn = arg as (tx: Prisma.TransactionClient) => Promise<unknown>;
    if (!this.auditSafetyNet) {
      return super.$transaction((tx) => fn(withoutDeleted(tx)), options as never);
    }
    return super.$transaction(async (raw) => {
      const tx = withoutDeleted(raw);
      const scope = new AuditCoverageScope();
      const result = await fn(wrapTransactionForAudit(tx, scope));
      scope.throwIfViolations();
      return result;
    }, options as never);
  }
}
