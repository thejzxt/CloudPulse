import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { asyncHandler } from '../../utils/asyncHandler';
import { sendPaginated } from '../../utils/response';
import { listAuditLogs } from './audit.service';

const auditQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  action: z.string().trim().max(100).optional(),
  entityType: z.string().trim().max(80).optional(),
  actorId: z.string().trim().max(80).optional(),
  search: z.string().trim().max(100).optional(),
});

export const auditRouter = Router();

auditRouter.use(authenticate);

auditRouter.get(
  '/',
  validate({ query: auditQuerySchema }),
  asyncHandler(async (req, res) => {
    const query = req.query as unknown as z.infer<typeof auditQuerySchema>;
    const result = await listAuditLogs(query);
    sendPaginated(res, result.items, result.pagination);
  }),
);
