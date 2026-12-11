import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { logger } from '../../utils/logger';

export interface RecordAuditInput {
  actorId?: string | null;
  actorEmail?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  details?: Prisma.InputJsonValue;
  ipAddress?: string | null;
}

export async function recordAuditLog(input: RecordAuditInput): Promise<void> {
  try {
    await prisma.auditLog.create({
      data: {
        actorId: input.actorId ?? null,
        actorEmail: input.actorEmail ?? null,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId ?? null,
        details: input.details ?? undefined,
        ipAddress: input.ipAddress ?? null,
      },
    });
  } catch (error) {
    // Audit logging failures should be logged without breaking primary business workflows
    logger.error({ error, action: input.action }, 'Failed to write audit log entry');
  }
}

export interface AuditListParams {
  page: number;
  limit: number;
  action?: string;
  entityType?: string;
  actorId?: string;
  search?: string;
}

export async function listAuditLogs(params: AuditListParams) {
  const where: Prisma.AuditLogWhereInput = {};

  if (params.action) {
    where.action = { contains: params.action };
  }
  if (params.entityType) {
    where.entityType = params.entityType;
  }
  if (params.actorId) {
    where.actorId = params.actorId;
  }
  if (params.search) {
    where.OR = [
      { action: { contains: params.search } },
      { entityType: { contains: params.search } },
      { actorEmail: { contains: params.search } },
    ];
  }

  const skip = (params.page - 1) * params.limit;
  const [items, total] = await Promise.all([
    prisma.auditLog.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip,
      take: params.limit,
      include: {
        actor: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
      },
    }),
    prisma.auditLog.count({ where }),
  ]);

  return {
    items,
    pagination: {
      page: params.page,
      limit: params.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / params.limit)),
    },
  };
}
