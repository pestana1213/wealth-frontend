import type { Area, Step } from './format';

/*
 * S13. What an investment account is invested in: assets, and on each
 * valuation the part each of them makes of it. Assets and valuations can be
 * edited, with the versions of S3, and the snapshot holds both.
 */

const WORLD = '@new:world';
const CASH = '@new:cash';
const VALUE = '/accounts/@account/valuations/@new:value';

const broker: Step = {
  method: 'POST',
  path: '/accounts',
  body: { name: 'Broker', type: 'INVESTMENT', currentAmount: '1000.00' },
  status: 201,
  capture: { account: 'id' },
};
const asset = (
  id: string,
  name: string,
  assetClass: string,
  status = 201,
): Step => ({
  method: 'POST',
  path: '/assets',
  body: { id, name, assetClass },
  status,
});
const line = (assetId: string, value: string) => ({ assetId, value });
const value = (more: object = {}, status = 201, returns?: unknown): Step => ({
  method: 'POST',
  path: '/accounts/@account/valuations',
  body: {
    id: '@new:value',
    value: '1100.00',
    valuedAt: '@today',
    lines: [line(CASH, '100.00'), line(WORLD, '900.50')],
    ...more,
  },
  status,
  returns,
});
const edit = (
  path: string,
  body: object,
  status = 200,
  returns?: unknown,
  more: Partial<Step> = {},
): Step => ({ method: 'PATCH', path, body, status, returns, ...more });
const snapshot = (returns: object): Step => ({
  method: 'GET',
  path: '/v1/snapshot',
  status: 200,
  returns,
});
const assets = [asset(WORLD, 'World', 'FUND'), asset(CASH, 'Cash', 'CASH')];
const start = [broker, ...assets, value()];

export default {
  item: 'S13',
  title: 'what an investment account is invested in',
  tests: [
    {
      rule: 'The dashboard says which accounts are for investments',
      steps: [
        broker,
        {
          method: 'GET',
          path: '/dashboard',
          status: 200,
          returns: { accounts: [{ name: 'Broker', type: 'INVESTMENT' }] },
        },
      ],
    },
    {
      rule: 'An asset keeps the id it was sent with, and the same create again changes nothing',
      steps: [
        { ...asset(WORLD, 'World', 'FUND') },
        asset(WORLD, 'World', 'FUND', 200),
        asset(WORLD, 'Another', 'FUND', 409),
        {
          method: 'GET',
          path: '/assets',
          status: 200,
          returns: [
            { id: WORLD, name: 'World', assetClass: 'FUND', version: 0 },
          ],
        },
      ],
    },
    {
      rule: 'The snapshot holds the assets and the lines of each valuation, with versions and amounts as text',
      steps: [
        ...start,
        snapshot({
          assets: [
            { id: WORLD, name: 'World', assetClass: 'FUND', version: 0 },
            { id: CASH, name: 'Cash', assetClass: 'CASH', version: 0 },
          ],
          valuations: [
            {
              id: '@new:value',
              version: 0,
              value: '1100.00',
              lines: [
                { assetId: WORLD, value: '900.50' },
                { assetId: CASH, value: '100.00' },
              ],
            },
          ],
        }),
      ],
    },
    {
      rule: 'A valuation sent again with its lines in another order answers 200, and with other lines 409',
      steps: [
        ...start,
        value({ lines: [line(WORLD, '900.50'), line(CASH, '100.00')] }, 200),
        value({ lines: [line(WORLD, '900.50')] }, 409),
        value({ lines: undefined }, 409),
      ],
    },
    {
      rule: 'An edit of a valuation replaces its value or its lines, keeps its date and what was invested, and counts a version',
      steps: [
        ...start,
        edit(VALUE, { value: '1200.00', version: 0 }, 200, {
          value: 1200,
          invested: 1000,
          valuedAt: '@today',
          lines: [{ assetId: WORLD }, { assetId: CASH }],
          version: 1,
        }),
        edit(VALUE, { lines: [], version: 1 }, 200, {
          value: 1200,
          lines: [],
          version: 2,
        }),
        edit(VALUE, { value: '1200.00', version: 2 }, 200, { version: 2 }),
      ],
    },
    {
      rule: 'An edit from an old version answers 409 with the record as it is now, for an asset and for a valuation',
      steps: [
        ...start,
        edit('/assets/@new:world', { name: 'Mine', version: 0 }, 200, {
          name: 'Mine',
          version: 1,
        }),
        edit('/assets/@new:world', { name: 'Theirs', version: 0 }, 409, {
          id: WORLD,
          name: 'Mine',
          version: 1,
        }),
        edit(VALUE, { value: '1300.00', version: 0 }),
        edit(VALUE, { value: '1400.00', version: 0 }, 409, {
          id: '@new:value',
          value: 1300,
          version: 1,
        }),
      ],
    },
    {
      rule: 'Lines over the value, an asset twice and a part worth nothing answer 400, and change nothing',
      steps: [
        ...start,
        edit(VALUE, { value: '1000.49' }, 400),
        edit(VALUE, { lines: [line(WORLD, '1100.01')] }, 400),
        edit(VALUE, { lines: [line(WORLD, '1'), line(WORLD, '2')] }, 400),
        edit(VALUE, { lines: [line(WORLD, '0.00')] }, 400),
        snapshot({ valuations: [{ version: 0, value: '1100.00' }] }),
      ],
    },
    {
      rule: "Another user's assets and valuations answer 404",
      steps: [
        ...start,
        edit('/assets/@new:world', { name: 'X' }, 404, undefined, {
          user: 'other',
        }),
        edit(VALUE, { value: '1' }, 404, undefined, { user: 'other' }),
        {
          method: 'GET',
          path: '/assets',
          user: 'other',
          status: 200,
          returns: [],
        },
        {
          ...broker,
          user: 'other',
          capture: { theirs: 'id' },
        },
        {
          method: 'POST',
          path: '/accounts/@theirs/valuations',
          user: 'other',
          body: {
            value: '5.00',
            valuedAt: '@today',
            lines: [line(WORLD, '1.00')],
          },
          status: 404,
        },
      ],
    },
  ],
} satisfies Area;
