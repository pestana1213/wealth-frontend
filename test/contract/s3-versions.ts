import {
  account,
  bucket,
  weeklySince,
  type Area,
  type Step,
  type Test,
} from './format';

/*
 * S3. Two devices can edit the same record. An edit carries the "version" of
 * the record its device saw; when the record has changed since, the edit is
 * refused with 409 and the record as it is now, so the app can show both.
 *
 * The same three rules hold for each record below. Each starts from a record
 * just created and captured as @record.
 */

type Editable = {
  path: string; // the PATCH path
  create: Step[];
  // Two different edits.
  edit: object;
  otherEdit: object;
};

const records: Editable[] = [
  {
    path: '/accounts/@record',
    create: [{ ...account(), capture: { record: 'id', version: 'version' } }],
    edit: { name: 'Savings' },
    otherEdit: { name: 'Holidays' },
  },
  {
    path: '/buckets/@record',
    create: [
      account(),
      { ...bucket(), capture: { record: 'id', version: 'version' } },
    ],
    edit: { name: 'Boat' },
    otherEdit: { name: 'Bike' },
  },
  {
    path: '/goals/@record',
    create: [
      account(),
      bucket(),
      {
        method: 'POST',
        path: '/goals',
        body: { bucketId: '@bucket', goalAmount: '500.00' },
        status: 201,
        capture: { record: 'id', version: 'version' },
      },
    ],
    edit: { goalAmount: 600 },
    otherEdit: { goalAmount: 700 },
  },
  {
    path: '/v1/recurring/@record',
    create: [
      account(),
      { ...weeklySince(7), capture: { record: 'id', version: 'version' } },
    ],
    edit: { name: 'Pay' },
    otherEdit: { name: 'Bonus' },
  },
];

// The creates above also capture the version, which only the first rule
// needs: the others must not fail on it.
const withoutVersion = (steps: Step[]) =>
  steps.map(
    (step): Step =>
      step.capture?.version ? { ...step, capture: { record: 'id' } } : step,
  );

const rules = ({ path, create, edit, otherEdit }: Editable): Test[] => [
  {
    rule: `PATCH ${path} with the current version is applied and answers the record with its new version, so the old version is no longer accepted`,
    steps: [
      ...create,
      {
        method: 'PATCH',
        path,
        body: { ...edit, version: '@version' },
        status: 200,
        returns: { ...edit, version: '@present' },
      },
      {
        method: 'PATCH',
        path,
        body: { ...otherEdit, version: '@version' },
        status: 409,
      },
    ],
  },
  {
    // 0 is the oldest version a record can have; after one edit it is not
    // the current one, whatever number versions start at.
    rule: `PATCH ${path} with a version that is not the current one answers 409 with the record as it is`,
    steps: [
      ...withoutVersion(create),
      { method: 'PATCH', path, body: edit, status: 200 },
      {
        method: 'PATCH',
        path,
        body: { ...otherEdit, version: 0 },
        status: 409,
        returns: { id: '@record', ...edit, version: '@present' },
      },
    ],
  },
  {
    rule: `PATCH ${path} without a version is applied`,
    asToday: true,
    steps: [
      ...withoutVersion(create),
      { method: 'PATCH', path, body: edit, status: 200 },
      {
        method: 'PATCH',
        path,
        body: otherEdit,
        status: 200,
        returns: otherEdit,
      },
    ],
  },
];

export default {
  item: 'S3',
  title: 'edits carry the version they are based on',
  tests: [
    ...records.flatMap(rules),
    {
      rule: 'GET /v1/recurring returns each recurring with its version',
      steps: [
        account(),
        weeklySince(7),
        {
          method: 'GET',
          path: '/v1/recurring',
          status: 200,
          returns: [{ id: '@recurring', version: '@present' }],
        },
      ],
    },
  ],
} satisfies Area;
