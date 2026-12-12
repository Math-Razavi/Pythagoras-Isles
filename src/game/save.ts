import { STAGES } from '../sim/curriculum';
import type { CampaignSave } from '../sim/types';

export const SAVE_KEY = 'pythagoras.expedition.v2';

export function parseSave(raw: string | null): CampaignSave | null {
  if (!raw) return null;
  try {
    const data = JSON.parse(raw) as CampaignSave;
    const finite = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0;
    const indices = (v: unknown): v is number[] => Array.isArray(v) && v.length <= 1000 && v.every(n => finite(n) && Number.isInteger(n));
    if (data.version !== 2 || !['ava', 'kian', 'tara'].includes(data.character)) return null;
    if (!Array.isArray(data.solvedStages) || data.solvedStages.length !== STAGES.length || !data.solvedStages.every(v => typeof v === 'boolean')) return null;
    // Campaign crossings are solved sequentially; reject corrupt progress rather than inventing it.
    const firstFalse = data.solvedStages.indexOf(false);
    if (firstFalse >= 0 && data.solvedStages.slice(firstFalse).some(Boolean)) return null;
    if (!indices(data.attemptsByStage) || data.attemptsByStage.length !== STAGES.length) return null;
    if (!indices(data.defeatedEnemies) || !indices(data.collectedPickups)) return null;
    if (!finite(data.island) || !Number.isInteger(data.island) || data.island > STAGES.length || !finite(data.seed) || !Number.isInteger(data.seed)) return null;
    for (const field of ['score', 'xp', 'crystals', 'enemiesDefeated', 'deaths', 'timeSec'] as const) if (!finite(data[field]) || data[field] > 1e9) return null;
    for (const upgrade of ['power', 'vitality', 'haste'] as const) if (!data.upgrades || !Number.isInteger(data.upgrades[upgrade]) || data.upgrades[upgrade] < 0 || data.upgrades[upgrade] > 3) return null;
    return data;
  } catch { return null; }
}

export function readSave(): CampaignSave | null {
  try { return parseSave(localStorage.getItem(SAVE_KEY)); } catch { return null; }
}

export function writeSave(save: CampaignSave): boolean {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); return true; } catch { return false; }
}
