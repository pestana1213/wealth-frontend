import { byName } from '@/lib/local/rules/dashboard';
import {
  all,
  assetClass,
  name,
  optionalName,
  optionalVersion,
  uuid,
} from '@/lib/local/rules/input';
import {
  Refusal,
  stale,
  type AssetRow,
  type Version,
} from '@/lib/local/rules/model';
import type { Asset, AssetInput, AssetUpdate } from '@/lib/types';

/*
 * What the investment accounts are invested in (wealth-service's asset
 * actions). Two may share a name, and none is ever deleted: old valuations
 * name them.
 */

// POST /assets. `version` is what a new record starts at.
export function createAsset(
  input: AssetInput,
  id: string,
  version: Version,
): AssetRow | Refusal {
  const fields = all({
    name: name(input.name),
    assetClass: assetClass(input.assetClass),
  });
  return fields instanceof Refusal ? fields : { id, ...fields, version };
}

// PATCH /assets/{id}: omitted fields stay as they are.
export function updateAsset(
  assetId: unknown,
  body: AssetUpdate,
  asset: AssetRow | undefined,
): AssetRow | Refusal {
  const input = all({
    id: uuid(assetId),
    name: optionalName(body.name),
    assetClass: body.assetClass == null ? null : assetClass(body.assetClass),
    version: optionalVersion(body.version),
  });
  if (input instanceof Refusal) return input;
  if (!asset) return new Refusal(404, 'assetNotFound');
  if (stale(input.version, asset.version)) return new Refusal(409, 'stale');
  return {
    ...asset,
    name: input.name ?? asset.name,
    assetClass: input.assetClass ?? asset.assetClass,
  };
}

// GET /assets: by name.
export const listAssets = (assets: readonly AssetRow[]): Asset[] =>
  [...assets].sort(byName);
