// @vitest-environment node
import '../local/node-page';
import { describe, it } from 'vitest';
import { openNodeDb } from '@/lib/local/node-db';
import { openLocalStore } from '@/lib/local/store';
import { runScenario, type Scenario, type Step } from './run';

/*
 * Every scenario against LocalStore on an in-memory SQLite, in plain
 * `npm test`. The same scenarios run against wealth-service in
 * http.test.ts, so the two keep the same rules.
 */

const TODAY = '2026-12-03';

const scenarios = Object.values(
  import.meta.glob<Scenario>('../scenarios/*.json', {
    eager: true,
    import: 'default',
  }),
);

// LocalStore keeps no recurring transactions yet.
const RECURRING = new Set<Step['call']>([
  'recurring',
  'dueOccurrences',
  'createRecurring',
  'updateRecurring',
  'deleteRecurring',
  'confirmOccurrence',
  'skipOccurrence',
  'catchUpAuto',
]);

describe('parity: LocalStore', () => {
  for (const scenario of scenarios) {
    if (scenario.steps.some((step) => RECURRING.has(step.call))) {
      it.skip(`${scenario.name} (recurring: not on the device yet)`);
      continue;
    }
    it(scenario.name, async () => {
      const store = await openLocalStore(openNodeDb(), () => TODAY);
      await runScenario(scenario, { store, today: TODAY });
    });
  }
});
