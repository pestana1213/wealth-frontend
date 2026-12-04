// @vitest-environment node
import '../local/node-page';
import { describe, it } from 'vitest';
import { openNodeDb } from '@/lib/local/node-db';
import { openLocalStore } from '@/lib/local/store';
import { runScenario, type Scenario } from './run';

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

describe('parity: LocalStore', () => {
  for (const scenario of scenarios) {
    it(scenario.name, async () => {
      const store = await openLocalStore(openNodeDb(), () => TODAY);
      await runScenario(scenario, {
        store,
        today: TODAY,
        catchUpAuto: () => store.catchUpAuto(),
      });
    });
  }
});
