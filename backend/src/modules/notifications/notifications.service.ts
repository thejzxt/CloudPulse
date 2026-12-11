import { NotificationType, Prisma, RoleName, Severity } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { emitUserNotification } from '../../sockets/socketServer';
import { ForbiddenError, NotFoundError } from '../../utils/errors';

export async function createNotificationForUser(input: {
  userId: string;
  type: NotificationType;
  title: string;
  message: string;
  severity?: Severity;
  relatedEntityType?: string;
  relatedEntityId?: string;
}) {
  const notification = await prisma.notification.create({
    data: {
      userId: input.userId,
      type: input.type,
      title: input.title,
      message: input.message,
      severity: input.severity ?? Severity.INFO,
      relatedEntityType: input.relatedEntityType ?? null,
      relatedEntityId: input.relatedEntityId ?? null,
    },
  });

  emitUserNotification(input.userId, notification);
  return notification;
}

export async function notifyActiveUsers(
  input: {
    type: NotificationType;
    title: string;
    message: string;
    severity?: Severity;
    relatedEntityType?: string;
    relatedEntityId?: string;
  },
  roles: RoleName[] = [RoleName.ADMIN, RoleName.OPERATOR],
) {
  const users = await prisma.user.findMany({
    where: {
      isActive: true,
      role: { name: { in: roles } },
    },
    select: { id: true },
  });

  await Promise.all(
    users.map((u) =>
      createNotificationForUser({
        ...input,
        userId: u.id,
      }),
    ),
  );
}

export async function listUserNotifications(params: {
  userId: string;
  page: number;
  limit: number;
  isRead?: boolean;
  type?: NotificationType;
}) {
  const where: Prisma.NotificationWhereInput = {
    userId: params.userId,
  };
  if (params.isRead !== undefined) {
    where.isRead = params.isRead;
  }
  if (params.type) {
    where.type = params.type;
  }

  const skip = (params.page - 1) * params.limit;
  const [items, total, unreadCount] = await Promise.all([
    prisma.notification.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip,
      take: params.limit,
    }),
    prisma.notification.count({ where }),
    prisma.notification.count({ where: { userId: params.userId, isRead: false } }),
  ]);

  return {
    items,
    unreadCount,
    pagination: {
      page: params.page,
      limit: params.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / params.limit)),
    },
  };
}

export async function markNotificationRead(id: string, userId: string) {
  const existing = await prisma.notification.findUnique({ where: { id } });
  if (!existing) {
    throw new NotFoundError('Notification not found');
  }
  if (existing.userId !== userId) {
    throw new ForbiddenError('Cannot modify another user notification');
  }

  return prisma.notification.update({
    where: { id },
    data: {
      isRead: true,
      readAt: existing.readAt ?? new Date(),
    },
  });
}

export async function markAllNotificationsRead(userId: string) {
  const result = await prisma.notification.updateMany({
    where: { userId, isRead: false },
    data: { isRead: true, readAt: new Date() },
  });
  return { updatedCount: result.count };
}
