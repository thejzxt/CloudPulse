import bcrypt from 'bcryptjs';
import { Prisma, RoleName } from '@prisma/client';
import { getEnv } from '../../config/env';
import { prisma } from '../../config/prisma';
import { BadRequestError, ConflictError, NotFoundError } from '../../utils/errors';
import { recordAuditLog } from '../audit/audit.service';

function formatUser(user: {
  id: string;
  name: string;
  email: string;
  isActive: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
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
    updatedAt: user.updatedAt,
  };
}

export async function listUsers(params: {
  page: number;
  limit: number;
  role?: RoleName;
  isActive?: boolean;
  search?: string;
}) {
  const where: Prisma.UserWhereInput = {};
  if (params.role) {
    where.role = { name: params.role };
  }
  if (params.isActive !== undefined) {
    where.isActive = params.isActive;
  }
  if (params.search) {
    where.OR = [
      { name: { contains: params.search } },
      { email: { contains: params.search } },
    ];
  }

  const skip = (params.page - 1) * params.limit;
  const [users, total] = await Promise.all([
    prisma.user.findMany({
      where,
      skip,
      take: params.limit,
      orderBy: { createdAt: 'desc' },
      include: {
        role: { select: { name: true, description: true } },
      },
    }),
    prisma.user.count({ where }),
  ]);

  return {
    items: users.map(formatUser),
    pagination: {
      page: params.page,
      limit: params.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / params.limit)),
    },
  };
}

export async function getUserById(id: string) {
  const user = await prisma.user.findUnique({
    where: { id },
    include: {
      role: { select: { name: true, description: true } },
    },
  });
  if (!user) {
    throw new NotFoundError('User not found');
  }
  return formatUser(user);
}

export async function createUser(
  input: {
    name: string;
    email: string;
    password: string;
    role: RoleName;
    isActive: boolean;
  },
  actor: { id: string; email: string; ipAddress?: string },
) {
  const existing = await prisma.user.findUnique({ where: { email: input.email } });
  if (existing) {
    throw new ConflictError('A user with this email already exists');
  }

  const role = await prisma.role.upsert({
    where: { name: input.role },
    update: {},
    create: {
      name: input.role,
      description:
        input.role === RoleName.ADMIN
          ? 'Platform administrator with full access'
          : 'Monitoring and incident response operator',
    },
  });

  const env = getEnv();
  const passwordHash = await bcrypt.hash(input.password, env.BCRYPT_ROUNDS);

  const user = await prisma.user.create({
    data: {
      name: input.name,
      email: input.email,
      passwordHash,
      roleId: role.id,
      isActive: input.isActive,
    },
    include: {
      role: { select: { name: true, description: true } },
    },
  });

  await recordAuditLog({
    actorId: actor.id,
    actorEmail: actor.email,
    action: 'USER_CREATED',
    entityType: 'USER',
    entityId: user.id,
    details: { email: user.email, role: user.role.name, isActive: user.isActive },
    ipAddress: actor.ipAddress,
  });

  return formatUser(user);
}

export async function updateUser(
  id: string,
  input: {
    name?: string;
    email?: string;
    password?: string;
    role?: RoleName;
    isActive?: boolean;
  },
  actor: { id: string; email: string; ipAddress?: string },
) {
  const existing = await prisma.user.findUnique({
    where: { id },
    include: { role: true },
  });
  if (!existing) {
    throw new NotFoundError('User not found');
  }

  if (id === actor.id && input.isActive === false) {
    throw new BadRequestError('You cannot deactivate your own account');
  }
  if (id === actor.id && input.role && input.role !== existing.role.name) {
    throw new BadRequestError('You cannot change your own role');
  }

  const data: Prisma.UserUpdateInput = {};
  if (input.name !== undefined) data.name = input.name;
  if (input.email !== undefined && input.email !== existing.email) {
    const emailTaken = await prisma.user.findUnique({ where: { email: input.email } });
    if (emailTaken) {
      throw new ConflictError('A user with this email already exists');
    }
    data.email = input.email;
  }
  if (input.password !== undefined) {
    data.passwordHash = await bcrypt.hash(input.password, getEnv().BCRYPT_ROUNDS);
  }
  if (input.isActive !== undefined) {
    data.isActive = input.isActive;
  }
  if (input.role !== undefined) {
    const roleRecord = await prisma.role.upsert({
      where: { name: input.role },
      update: {},
      create: {
        name: input.role,
        description:
          input.role === RoleName.ADMIN
            ? 'Platform administrator with full access'
            : 'Monitoring and incident response operator',
      },
    });
    data.role = { connect: { id: roleRecord.id } };
  }

  const updated = await prisma.user.update({
    where: { id },
    data,
    include: {
      role: { select: { name: true, description: true } },
    },
  });

  await recordAuditLog({
    actorId: actor.id,
    actorEmail: actor.email,
    action: 'USER_UPDATED',
    entityType: 'USER',
    entityId: updated.id,
    details: {
      updatedFields: Object.keys(input).filter((k) => k !== 'password'),
      role: updated.role.name,
      isActive: updated.isActive,
    },
    ipAddress: actor.ipAddress,
  });

  return formatUser(updated);
}

export async function deleteUser(
  id: string,
  actor: { id: string; email: string; ipAddress?: string },
) {
  if (id === actor.id) {
    throw new BadRequestError('You cannot delete your own account');
  }

  const existing = await prisma.user.findUnique({ where: { id } });
  if (!existing) {
    throw new NotFoundError('User not found');
  }

  await prisma.user.delete({ where: { id } });

  await recordAuditLog({
    actorId: actor.id,
    actorEmail: actor.email,
    action: 'USER_DELETED',
    entityType: 'USER',
    entityId: id,
    details: { deletedEmail: existing.email },
    ipAddress: actor.ipAddress,
  });
}
