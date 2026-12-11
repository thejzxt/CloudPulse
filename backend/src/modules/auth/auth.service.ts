import bcrypt from 'bcryptjs';
import { RoleName } from '@prisma/client';
import { getEnv } from '../../config/env';
import { prisma } from '../../config/prisma';
import { signAuthToken } from '../../middleware/auth';
import { ConflictError, UnauthorizedError } from '../../utils/errors';
import { recordAuditLog } from '../audit/audit.service';
import { LoginInput, RegisterInput } from './auth.schema';

function sanitizeUser(user: {
  id: string;
  name: string;
  email: string;
  isActive: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
  role: { name: RoleName; description: string };
}) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role.name,
    roleDescription: user.role.description,
    isActive: user.isActive,
    lastLoginAt: user.lastLoginAt,
    createdAt: user.createdAt,
  };
}

export async function registerUser(input: RegisterInput, ipAddress?: string) {
  const existing = await prisma.user.findUnique({
    where: { email: input.email },
    select: { id: true },
  });

  if (existing) {
    throw new ConflictError('An account with this email already exists');
  }

  const operatorRole = await prisma.role.upsert({
    where: { name: RoleName.OPERATOR },
    update: {},
    create: {
      name: RoleName.OPERATOR,
      description: 'Monitoring and incident response operator',
    },
  });

  const env = getEnv();
  const passwordHash = await bcrypt.hash(input.password, env.BCRYPT_ROUNDS);

  const user = await prisma.user.create({
    data: {
      name: input.name,
      email: input.email,
      passwordHash,
      roleId: operatorRole.id,
      isActive: true,
    },
    include: {
      role: {
        select: { name: true, description: true },
      },
    },
  });

  const token = signAuthToken({
    userId: user.id,
    email: user.email,
    role: user.role.name,
  });

  await recordAuditLog({
    actorId: user.id,
    actorEmail: user.email,
    action: 'AUTH_REGISTER',
    entityType: 'USER',
    entityId: user.id,
    details: { role: user.role.name },
    ipAddress,
  });

  return {
    token,
    user: sanitizeUser(user),
  };
}

export async function loginUser(input: LoginInput, ipAddress?: string) {
  const user = await prisma.user.findUnique({
    where: { email: input.email },
    include: {
      role: {
        select: { name: true, description: true },
      },
    },
  });

  if (!user) {
    await recordAuditLog({
      actorEmail: input.email,
      action: 'AUTH_LOGIN_FAILED',
      entityType: 'USER',
      details: { reason: 'Unknown email' },
      ipAddress,
    });
    throw new UnauthorizedError('Invalid email or password');
  }

  const passwordMatches = await bcrypt.compare(input.password, user.passwordHash);
  if (!passwordMatches) {
    await recordAuditLog({
      actorId: user.id,
      actorEmail: user.email,
      action: 'AUTH_LOGIN_FAILED',
      entityType: 'USER',
      entityId: user.id,
      details: { reason: 'Invalid password' },
      ipAddress,
    });
    throw new UnauthorizedError('Invalid email or password');
  }

  if (!user.isActive) {
    throw new UnauthorizedError('User account has been deactivated');
  }

  const updated = await prisma.user.update({
    where: { id: user.id },
    data: { lastLoginAt: new Date() },
    include: {
      role: {
        select: { name: true, description: true },
      },
    },
  });

  const token = signAuthToken({
    userId: updated.id,
    email: updated.email,
    role: updated.role.name,
  });

  await recordAuditLog({
    actorId: updated.id,
    actorEmail: updated.email,
    action: 'AUTH_LOGIN',
    entityType: 'USER',
    entityId: updated.id,
    ipAddress,
  });

  return {
    token,
    user: sanitizeUser(updated),
  };
}

export async function getCurrentUserProfile(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      role: {
        select: { name: true, description: true },
      },
    },
  });

  if (!user) {
    throw new UnauthorizedError('User not found');
  }

  return sanitizeUser(user);
}
