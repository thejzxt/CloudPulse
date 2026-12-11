import { NextFunction, Request, Response } from 'express';
import jwt, { JwtPayload } from 'jsonwebtoken';
import { RoleName } from '@prisma/client';
import { getEnv } from '../config/env';
import { prisma } from '../config/prisma';
import { ForbiddenError, UnauthorizedError } from '../utils/errors';

export interface CloudPulseJwtPayload extends JwtPayload {
  sub: string;
  email: string;
  role: RoleName;
}

export function signAuthToken(payload: { userId: string; email: string; role: RoleName }): string {
  const env = getEnv();
  return jwt.sign(
    {
      email: payload.email,
      role: payload.role,
    },
    env.JWT_SECRET,
    {
      subject: payload.userId,
      expiresIn: env.JWT_EXPIRES_IN as jwt.SignOptions['expiresIn'],
    },
  );
}

export function verifyAuthToken(token: string): CloudPulseJwtPayload {
  const env = getEnv();
  const decoded = jwt.verify(token, env.JWT_SECRET);
  if (typeof decoded === 'string' || !decoded.sub) {
    throw new UnauthorizedError('Invalid authentication token');
  }
  return decoded as CloudPulseJwtPayload;
}

export async function authenticate(req: Request, _res: Response, next: NextFunction) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedError('Missing or invalid authorization header');
    }

    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) {
      throw new UnauthorizedError('Missing authentication token');
    }

    const payload = verifyAuthToken(token);
    const user = await prisma.user.findUnique({
      where: { id: payload.sub },
      select: {
        id: true,
        email: true,
        name: true,
        isActive: true,
        role: {
          select: {
            name: true,
          },
        },
      },
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedError('User account is inactive or no longer exists');
    }

    req.user = {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role.name,
    };

    next();
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      next(error);
      return;
    }
    if (error instanceof jwt.JsonWebTokenError || error instanceof jwt.TokenExpiredError) {
      next(new UnauthorizedError('Authentication token is invalid or expired'));
      return;
    }
    next(error);
  }
}

export function requireRole(...allowedRoles: RoleName[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) {
      next(new UnauthorizedError('Authentication required'));
      return;
    }

    if (!allowedRoles.includes(req.user.role)) {
      next(new ForbiddenError('You do not have permission to perform this action'));
      return;
    }

    next();
  };
}
