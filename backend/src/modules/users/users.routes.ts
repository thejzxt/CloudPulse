import { RoleName } from '@prisma/client';
import { Router } from 'express';
import { authenticate, requireRole } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { asyncHandler } from '../../utils/asyncHandler';
import {
  createUserController,
  deleteUserController,
  getUserController,
  listUsersController,
  updateUserController,
} from './users.controller';
import {
  createUserSchema,
  listUsersQuerySchema,
  updateUserSchema,
  userIdParamSchema,
} from './users.schema';

export const usersRouter = Router();

usersRouter.use(authenticate, requireRole(RoleName.ADMIN));

usersRouter.get('/', validate({ query: listUsersQuerySchema }), asyncHandler(listUsersController));
usersRouter.post('/', validate({ body: createUserSchema }), asyncHandler(createUserController));
usersRouter.get('/:id', validate({ params: userIdParamSchema }), asyncHandler(getUserController));
usersRouter.put(
  '/:id',
  validate({ params: userIdParamSchema, body: updateUserSchema }),
  asyncHandler(updateUserController),
);
usersRouter.delete(
  '/:id',
  validate({ params: userIdParamSchema }),
  asyncHandler(deleteUserController),
);
