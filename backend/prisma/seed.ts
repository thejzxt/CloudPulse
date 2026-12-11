import bcrypt from 'bcryptjs';
import { PrismaClient, RoleName } from '@prisma/client';
import dotenv from 'dotenv';
import path from 'node:path';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });
dotenv.config({ path: path.resolve(process.cwd(), '../.env') });

const prisma = new PrismaClient();

async function main() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Development seed script must not be executed in production');
  }

  const adminEmail = (process.env.SEED_ADMIN_EMAIL ?? 'admin@cloudpulse.local').toLowerCase();
  const adminPassword = process.env.SEED_ADMIN_PASSWORD;
  const operatorEmail = (process.env.SEED_OPERATOR_EMAIL ?? 'operator@cloudpulse.local').toLowerCase();
  const operatorPassword = process.env.SEED_OPERATOR_PASSWORD;

  if (!adminPassword || adminPassword.length < 8) {
    throw new Error('SEED_ADMIN_PASSWORD must be set (at least 8 chars) to run dev seed');
  }

  const rounds = Number(process.env.BCRYPT_ROUNDS ?? 12);

  const adminRole = await prisma.role.upsert({
    where: { name: RoleName.ADMIN },
    update: {},
    create: {
      name: RoleName.ADMIN,
      description: 'Platform administrator with full access',
    },
  });

  const operatorRole = await prisma.role.upsert({
    where: { name: RoleName.OPERATOR },
    update: {},
    create: {
      name: RoleName.OPERATOR,
      description: 'Monitoring and incident response operator',
    },
  });

  const adminHash = await bcrypt.hash(adminPassword, rounds);
  await prisma.user.upsert({
    where: { email: adminEmail },
    update: {
      roleId: adminRole.id,
      isActive: true,
    },
    create: {
      name: 'Platform Administrator',
      email: adminEmail,
      passwordHash: adminHash,
      roleId: adminRole.id,
      isActive: true,
    },
  });

  if (operatorPassword && operatorPassword.length >= 8) {
    const operatorHash = await bcrypt.hash(operatorPassword, rounds);
    await prisma.user.upsert({
      where: { email: operatorEmail },
      update: {
        roleId: operatorRole.id,
        isActive: true,
      },
      create: {
        name: 'On-Call Operator',
        email: operatorEmail,
        passwordHash: operatorHash,
        roleId: operatorRole.id,
        isActive: true,
      },
    });
  }

  // Default global alert rules for backend infrastructure metrics (real metrics only)
  const defaultRules = [
    {
      name: 'High Backend CPU Utilization',
      description: 'Triggers when backend Node.js process CPU utilization exceeds 85%',
      metricType: 'CPU_PERCENT' as const,
      operator: 'GTE' as const,
      threshold: 85,
      severity: 'WARNING' as const,
      cooldownSec: 300,
    },
    {
      name: 'High Backend Memory Utilization',
      description: 'Triggers when backend memory utilization exceeds 85%',
      metricType: 'MEMORY_PERCENT' as const,
      operator: 'GTE' as const,
      threshold: 85,
      severity: 'WARNING' as const,
      cooldownSec: 300,
    },
    {
      name: 'Elevated API Error Rate',
      description: 'Triggers when HTTP 5xx error rate exceeds 5%',
      metricType: 'ERROR_RATE_PERCENT' as const,
      operator: 'GTE' as const,
      threshold: 5,
      severity: 'CRITICAL' as const,
      cooldownSec: 300,
    },
  ];

  for (const rule of defaultRules) {
    const existing = await prisma.alertRule.findFirst({
      where: { name: rule.name, serviceId: null },
    });
    if (!existing) {
      await prisma.alertRule.create({ data: rule });
    }
  }

  console.log(`Seeded roles and development accounts (${adminEmail})`);
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
