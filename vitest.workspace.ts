import { defineWorkspace } from 'vitest/config';

export default defineWorkspace([
  {
    test: {
      name: 'unit',
      include: [
        'tests/unit/**/*.test.ts',
        'packages/*/src/**/*.test.ts',
        'services/*/src/**/*.test.ts',
        'workers/*/src/**/*.test.ts',
        'simulators/*/src/**/*.test.ts',
      ],
      environment: 'node',
    },
  },
  {
    test: {
      name: 'integration',
      include: ['tests/integration/**/*.test.ts'],
      environment: 'node',
      testTimeout: 30_000,
      hookTimeout: 30_000,
    },
  },
  {
    test: {
      name: 'scenario-infra',
      include: ['tests/scenarios/scenario-01-payment.test.ts'],
      environment: 'node',
      testTimeout: 30_000,
      hookTimeout: 30_000,
    },
  },
  {
    test: {
      name: 'scenarios',
      include: [
        'tests/scenarios/scenario-02-allocation.test.ts',
        'tests/scenarios/scenario-04-admit-card.test.ts',
        'tests/scenarios/scenario-07-scanning.test.ts',
        'tests/scenarios/scenario-10-revised-key.test.ts',
      ],
      environment: 'node',
      testTimeout: 30_000,
      hookTimeout: 30_000,
    },
  },
  {
    test: {
      name: 'load',
      include: ['tests/load/**/*.test.ts'],
      environment: 'node',
      testTimeout: 120_000,
      hookTimeout: 30_000,
    },
  },
]);
