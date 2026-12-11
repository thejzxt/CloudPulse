import { NotificationType } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { asyncHandler } from '../../utils/asyncHandler';
import { sendSuccess } from '../../utils/response';
import {
  listUserNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from './notifications.service';

const listNotificationsSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  isRead: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === 'true')),
  type: z.nativeEnum(NotificationType).optional(),
});

const notificationIdParamSchema = z.object({
  id: z.string().min(1),
});

export const notificationsRouter = Router();

notificationsRouter.use(authenticate);

notificationsRouter.get(
  '/',
  validate({ query: listNotificationsSchema }),
  asyncHandler(async (req, res) => {
    const query = req.query as unknown as z.infer<typeof listNotificationsSchema>;
    const result = await listUserNotifications({
      userId: req.user!.id,
      ...query,
    });
    res.status(200).json({
      success: true,
      data: result.items,
      unreadCount: result.unreadCount,
      pagination: result.pagination,
    });
  }),
);

notificationsRouter.patch(
  '/read-all',
  asyncHandler(async (req, res) => {
    const result = await markAllNotificationsRead(req.user!.id);
    sendSuccess(res, result, 200, 'All notifications marked as read');
  }),
);

notificationsRouter.patch(
  '/:id/read',
  validate({ params: notificationIdParamSchema }),
  asyncHandler(async (req, res) => {
    const updated = await markNotificationRead(String(req.params.id), req.user!.id);
    sendSuccess(res, updated, 200, 'Notification marked as read');
  }),
);
