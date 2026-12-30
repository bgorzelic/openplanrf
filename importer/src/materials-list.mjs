// Wall material choices for the importer, built from the engine material tables (read-only import).
import { P2040, EMPIRICAL_5GHZ } from '../../engine/src/materials.mjs';

const EMPIRICAL_NAMES = { drywallPartition: 'drywall partition', limeBrick: 'lime brick', heavyConcrete: 'heavy concrete', chipBoard: 'chipboard partition' };

export const DEFAULT_MATERIAL = 'drywallPartition';

// id is the key in EMPIRICAL_5GHZ or P2040 (the two key sets do not collide).
export const MATERIALS = [
  ...Object.entries(EMPIRICAL_5GHZ).map(([id, db]) => ({ id, group: 'Measured partitions (iBwave 2018)', label: `${EMPIRICAL_NAMES[id] ?? id} (measured ${db} dB @5 GHz, iBwave 2018)` })),
  ...Object.keys(P2040).map((id) => ({ id, group: 'ITU-R P.2040-4 slab model', label: `${id} (ITU-R P.2040 slab)` })),
];

const BY_ID = new Map(MATERIALS.map((m) => [m.id, m]));
export const materialLabel = (id) => BY_ID.get(id)?.label ?? `${id} (unknown material)`;
export const isKnownMaterial = (id) => BY_ID.has(id);
