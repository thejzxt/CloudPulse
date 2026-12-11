import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { getEnv } from '../../config/env';
import { authenticate } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { asyncHandler } from '../../utils/asyncHandler';
import { loginController, logoutController, meController, registerController } from './auth.controller';
import { loginSchema, registerSchema } from './auth.schema';

const env = getEnv();

const authLimiter = rateLimit({
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  max: env.AUTH_RATE_LIMIT_MAX,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      code: 'RATE_LIMIT_EXCEEDED',
      message: 'Too many authentication attempts. Please try again later.',
    },
  },
});

export const authRouter = Router();

authRouter.post('/register', authLimiter, validate(registerSchema), asyncHandler(registerController));
authRouter.post('/login', authLimiter, validate(loginSchema), asyncHandler(loginController));
authRouter.post('/logout', authenticate, asyncHandler(logoutController));
authRouter.get('/me', authenticate, asyncHandler(meController));
