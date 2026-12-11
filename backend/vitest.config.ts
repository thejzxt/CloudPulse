import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    clearMocks: true,
    restoreMocks: true,
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: 'mysql://test:test@localhost:3306/cloudpulse_test',
      JWT_SECRET: 'test-jwt-secret-key-at-least-32-chars-long',
      BCRYPT_ROUNDS: '4',
      ALLOW_PRIVATE_MONITORING_TARGETS: 'false',
    },
  },
});
