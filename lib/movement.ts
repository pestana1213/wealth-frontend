import { money } from '@/lib/format';
import type { Account, Bucket, Transaction } from '@/lib/types';

/*
 * A movement goes from one side to another. Each side is an account, a bucket
 * (the server finds its account) or outside the app. The type is never chosen:
 * no origin is income, no destination is an expense, both is a transfer.
 */

// What the movement does, as the person reads it. The API only knows INCOME,
// EXPENSE and TRANSFER; the last three are transfers inside one account, which
// leave the account's balance as it was.
export type Effect =
  | 'INCOME'
  | 'EXPENSE'
  | 'TRANSFER'
  | 'ALLOCATE'
  | 'DEALLOCATE'
  | 'REALLOCATE';

export const EFFECT_LABEL: Record<Effect, string> = {
  INCOME: 'Entrada',
  EXPENSE: 'Saída',
  TRANSFER: 'Transferência',
  ALLOCATE: 'Alocação',
  DEALLOCATE: 'Desalocação',
  REALLOCATE: 'Realocação',
};

// Entry points that open the form already pointed somewhere. Only a start: the
// person can change either side, and the type follows.
export type Preset = 'INCOME' | 'EXPENSE' | 'TRANSFER' | 'ALLOCATE';

// A side is written as one string so a chip can hold it: '' is not chosen yet,
// OUTSIDE is money entering or leaving, the rest name an account or a bucket.
export const OUTSIDE = 'outside';
export const accountSide = (id: string) => `account:${id}`;
export const bucketSide = (id: string) => `bucket:${id}`;

export type Side =
  | { kind: 'outside' }
  | { kind: 'account'; id: string }
  | { kind: 'bucket'; id: string };

export function parseSide(key: string): Side | null {
  if (key === OUTSIDE) return { kind: 'outside' };
  const match = /^(account|bucket):(.+)$/.exec(key);
  return match
    ? { kind: match[1] as 'account' | 'bucket', id: match[2] }
    : null;
}

export type Draft = {
  from: string;
  to: string;
  amount: string; // decimal string, already normalised
  category: string;
  occurredAt: string;
  description: string;
};

// The body of POST /transactions.
export type Movement = {
  fromAccountId: string | null;
  fromBucketId: string | null;
  toAccountId: string | null;
  toBucketId: string | null;
  transactionAmount: string;
  category: string;
  occurredAt: string;
  description?: string;
};

export type Places = { accounts: Account[]; buckets: Bucket[] };

export const blankDraft = (date: string): Draft => ({
  from: '',
  to: '',
  amount: '',
  category: 'OTHER',
  occurredAt: date,
  description: '',
});

export function toMovement(draft: Draft): Movement {
  const from = parseSide(draft.from);
  const to = parseSide(draft.to);
  const note = draft.description.trim();
  return {
    fromAccountId: from?.kind === 'account' ? from.id : null,
    fromBucketId: from?.kind === 'bucket' ? from.id : null,
    toAccountId: to?.kind === 'account' ? to.id : null,
    toBucketId: to?.kind === 'bucket' ? to.id : null,
    transactionAmount: draft.amount,
    category: draft.category,
    occurredAt: draft.occurredAt,
    ...(note ? { description: note } : {}),
  };
}

const findBucket = (places: Places, id: string) =>
  places.buckets.find((item) => item.id === id);
const findAccount = (places: Places, id: string) =>
  places.accounts.find((item) => item.id === id);

// The account a side's money is in: its own, or its bucket's.
function accountOf(side: Side | null, places: Places): string | undefined {
  if (!side || side.kind === 'outside') return undefined;
  return side.kind === 'account'
    ? side.id
    : findBucket(places, side.id)?.accountId;
}

function classify(
  from: Side | null,
  to: Side | null,
  fromAccount: string | undefined,
  toAccount: string | undefined,
): Effect | null {
  const fromOutside = !from || from.kind === 'outside';
  const toOutside = !to || to.kind === 'outside';
  if (fromOutside && toOutside) return null;
  if (fromOutside) return 'INCOME';
  if (toOutside) return 'EXPENSE';
  if (fromAccount && fromAccount === toAccount) {
    if (from.kind === 'account' && to.kind === 'bucket') return 'ALLOCATE';
    if (from.kind === 'bucket' && to.kind === 'account') return 'DEALLOCATE';
    if (from.kind === 'bucket' && to.kind === 'bucket') return 'REALLOCATE';
  }
  return 'TRANSFER';
}

// Null until both sides are chosen.
export function effectOf(draft: Draft, places: Places): Effect | null {
  if (!draft.from || !draft.to) return null;
  const from = parseSide(draft.from);
  const to = parseSide(draft.to);
  return classify(from, to, accountOf(from, places), accountOf(to, places));
}

// The same reading for a movement already in the history. A bucket is placed
// in the account it is in today; it may have moved since.
export function historyEffect(
  item: Transaction,
  bucketAccount: (bucketId: string) => string | undefined,
): Effect {
  if (item.type === 'INCOME') return 'INCOME';
  if (item.type === 'EXPENSE') return 'EXPENSE';
  const side = (end: Transaction['source']): Side | null =>
    end
      ? { kind: end.type === 'BUCKET' ? 'bucket' : 'account', id: end.id }
      : null;
  const home = (end: Transaction['source']) =>
    !end ? undefined : end.type === 'ACCOUNT' ? end.id : bucketAccount(end.id);
  return (
    classify(
      side(item.source),
      side(item.destination),
      home(item.source),
      home(item.destination),
    ) ?? 'TRANSFER'
  );
}

// Where the form starts for each entry point.
export function presetDraft(preset: Preset, places: Places): Partial<Draft> {
  const { accounts } = places;
  const only = accounts.length === 1 ? accountSide(accounts[0].id) : '';
  switch (preset) {
    case 'INCOME':
      return { from: OUTSIDE, to: only };
    case 'EXPENSE':
      return { from: only, to: OUTSIDE };
    case 'TRANSFER':
      return accounts.length === 2
        ? { from: accountSide(accounts[0].id), to: accountSide(accounts[1].id) }
        : { from: only, to: '' };
    case 'ALLOCATE':
      return { from: only, to: '' };
  }
}

// Why an entry point cannot be used with what the person has, if anything.
export function blocker(preset: Preset | undefined, places: Places): string {
  if (!places.accounts.length) return 'Adiciona primeiro uma conta.';
  if (
    preset === 'TRANSFER' &&
    places.accounts.length < 2 &&
    !places.buckets.length
  )
    return 'Precisas de outra conta ou de uma finalidade para transferir.';
  if (preset === 'ALLOCATE' && !places.buckets.length)
    return 'Cria primeiro uma finalidade para lhe dares dinheiro.';
  return '';
}

// The first thing still missing or wrong, so the save button can say it.
// A recurring happens later, when the bucket's balance is not known yet, so it
// skips the balance check.
export function missing(
  draft: Draft,
  places: Places,
  { later = false }: { later?: boolean } = {},
): string {
  if (!draft.amount) return 'Indica o montante';
  if (!draft.from) return 'Escolhe de onde sai';
  if (!draft.to) return 'Escolhe para onde vai';
  if (draft.from === OUTSIDE && draft.to === OUTSIDE)
    return 'Escolhe uma conta ou finalidade';
  if (draft.from === draft.to) return 'A origem e o destino são iguais';
  const from = parseSide(draft.from);
  if (from?.kind === 'bucket' && !later) {
    // Accounts can go below zero; buckets cannot.
    const bucket = findBucket(places, from.id);
    if (bucket && Number(draft.amount) > Number(bucket.currentAmount))
      return `${bucket.name} só tem ${money(bucket.currentAmount)}`;
  }
  return '';
}

// How a side is named in a sentence. A bucket in another account says where.
function nameOf(key: string, places: Places, withAccount: boolean): string {
  const side = parseSide(key);
  if (!side) return '…';
  if (side.kind === 'outside') return 'fora';
  if (side.kind === 'account') return findAccount(places, side.id)?.name ?? '…';
  const bucket = findBucket(places, side.id);
  if (!bucket) return '…';
  const account = findAccount(places, bucket.accountId)?.name;
  return withAccount && account ? `${bucket.name} (${account})` : bucket.name;
}

// One plain sentence describing the effect, shown before saving.
export function outline(draft: Draft, places: Places): string {
  const value = draft.amount ? money(draft.amount) : 'O montante';
  const from = parseSide(draft.from);
  const to = parseSide(draft.to);
  const name = (key: string) => nameOf(key, places, false);
  const placed = (key: string) => nameOf(key, places, true);
  const home = (side: Side | null) =>
    findAccount(places, accountOf(side, places) ?? '')?.name ?? '…';
  switch (effectOf(draft, places)) {
    case null:
      return 'Escolhe de onde sai e para onde vai o dinheiro.';
    case 'INCOME':
      return to?.kind === 'bucket'
        ? `${value} entra em ${home(to)} e fica para ${name(draft.to)}. O total sobe.`
        : `${value} entra em ${name(draft.to)}. O total sobe.`;
    case 'EXPENSE':
      return from?.kind === 'bucket'
        ? `${value} sai de ${home(from)}, pago por ${name(draft.from)}. O total desce.`
        : `${value} sai de ${name(draft.from)}. O total desce.`;
    case 'TRANSFER':
      return `${value} passa de ${placed(draft.from)} para ${placed(draft.to)}. O total fica igual.`;
    case 'ALLOCATE':
      return `${value} de ${name(draft.from)} fica para ${name(draft.to)}. O saldo da conta não muda.`;
    case 'DEALLOCATE':
      return `${value} sai de ${name(draft.from)} e fica livre em ${name(draft.to)}. O saldo da conta não muda.`;
    case 'REALLOCATE':
      return `${value} passa de ${name(draft.from)} para ${name(draft.to)}, dentro de ${home(from)}. O saldo da conta não muda.`;
  }
}
