import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = dirname(fileURLToPath(import.meta.url));

const [scenario, ...options] = process.argv.slice(2);
const scenarioFiles = {
  1: {
    local: 'services/payment-service/src/service.test.ts',
    infrastructure: 'tests/scenarios/scenario-01-payment.test.ts',
    localProject: 'unit',
  },
  2: {
    local: 'tests/scenarios/scenario-02-allocation.test.ts',
    localProject: 'scenarios',
  },
  4: {
    local: 'tests/scenarios/scenario-04-admit-card.test.ts',
    localProject: 'scenarios',
  },
  7: {
    local: 'tests/scenarios/scenario-07-scanning.test.ts',
    localProject: 'scenarios',
  },
  10: {
    local: 'tests/scenarios/scenario-10-revised-key.test.ts',
    localProject: 'scenarios',
  },
};
const scenarioTests = scenarioFiles[scenario];
const useInfrastructure = options.includes('--infra');
if (
  !scenarioTests ||
  (options.includes('--local') && useInfrastructure) ||
  (useInfrastructure && !scenarioTests.infrastructure)
) {
  console.error(
    'Scenarios with local checks: 1, 2, 4, 7, 10. Usage: npm run scenario -- <n> --seed <seed> [--infra]',
  );
  process.exit(1);
}

const seedIndex = options.indexOf('--seed');
const seed = seedIndex >= 0 ? options[seedIndex + 1] : '1';
if (!seed || !/^\d+$/.test(seed) || !Number.isSafeInteger(Number(seed))) {
  console.error('Scenario seed must be a non-negative integer');
  process.exit(1);
}

process.stdout.write(`Scenario ${scenario} seed: ${seed}\n`);
const project = useInfrastructure ? 'scenario-infra' : scenarioTests.localProject;
const testFile = useInfrastructure ? scenarioTests.infrastructure : scenarioTests.local;
if (scenario === '1' && !useInfrastructure) {
  process.stdout.write(
    'Mode: local unit/mocked checks; database and RabbitMQ checks are deferred.\n',
  );
}
if (scenario === '4' || scenario === '7') {
  process.stdout.write(
    'Mode: local durable-worker contract checks; PostgreSQL and MinIO execution requires --infra.\n',
  );
}
if (scenario === '10') {
  process.stdout.write(
    'Mode: local scoring domain core; persistence, worker, and publication checks are deferred.\n',
  );
}
const result = spawnSync(
  process.execPath,
  [
    resolve(scriptDir, '..', 'node_modules', 'vitest', 'vitest.mjs'),
    'run',
    '--project',
    project,
    testFile,
  ],
  {
    stdio: 'inherit',
    env: { ...process.env, SCENARIO_SEED: seed, PROPERTY_SEED: seed },
  },
);

if (result.error) {
  console.error(result.error.message);
  process.exit(1);
}
process.exitCode = result.status ?? 1;
