// @vitest-environment node
import { describe, it } from 'vitest';
import type { Area } from './format';
import { runTest } from './run';

/*
 * The server contract for offline sync, against a running wealth-service.
 * Only `npm run test:contract` runs it (vitest --mode contract): today's
 * service does not meet it yet. See format.ts for how the areas read.
 */

const areas = Object.values(
  import.meta.glob<Area>('./s*.ts', { eager: true, import: 'default' }),
).sort((a, b) => a.item.localeCompare(b.item));

describe.skipIf(import.meta.env.MODE !== 'contract')('contract', () => {
  for (const area of areas) {
    const needs = area.needs ? ` (needs: ${area.needs})` : '';
    describe(`${area.item}: ${area.title}${needs}`, () => {
      for (const test of area.tests)
        it.concurrent(
          test.asToday ? `as today: ${test.rule}` : test.rule,
          () => runTest(test),
          300_000,
        );
    });
  }
});
