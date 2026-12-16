import { CueStickSpec, PoolCareerStats } from './types';

export const CUE_ARMORY: CueStickSpec[] = [
  {
    id: 'classic-maple',
    name: 'Classic Maple',
    subtitle: 'Starter Club Cue',
    powerMultiplier: 0.92,
    aimLength: 1.05,
    spinControl: 0.72,
    shotTimerSec: 30,
    shaftColor: '#EBD3AA',
    buttColor: '#5B2C16',
    wrapColor: '#1E1B18',
    accentColor: '#D4AF37',
    unlockRequirementText: 'Unlocked by default',
    requiredBalls: 0,
    requiredWins: 0,
  },
  {
    id: 'emerald-sovereign',
    name: 'Emerald Sovereign',
    subtitle: 'Precision Sightline',
    powerMultiplier: 0.99,
    aimLength: 1.45,
    spinControl: 0.92,
    shotTimerSec: 35,
    shaftColor: '#F3DFBA',
    buttColor: '#0F5132',
    wrapColor: '#062C1B',
    accentColor: '#34D399',
    unlockRequirementText: 'Pocket 3 balls or win 1 match',
    requiredBalls: 3,
    requiredWins: 1,
  },
  {
    id: 'obsidian-carbon',
    name: 'Obsidian Carbon',
    subtitle: 'High-Torque English',
    powerMultiplier: 1.06,
    aimLength: 1.75,
    spinControl: 1.15,
    shotTimerSec: 38,
    shaftColor: '#334155',
    buttColor: '#0F172A',
    wrapColor: '#020617',
    accentColor: '#38BDF8',
    unlockRequirementText: 'Pocket 10 balls or win 1 match',
    requiredBalls: 10,
    requiredWins: 1,
  },
  {
    id: 'sultan-rosewood',
    name: 'Sultan Rosewood',
    subtitle: 'Mother-of-Pearl Inlay',
    powerMultiplier: 1.11,
    aimLength: 2.0,
    spinControl: 1.24,
    shotTimerSec: 42,
    shaftColor: '#F5E6C8',
    buttColor: '#6B1D1A',
    wrapColor: '#3B0F0D',
    accentColor: '#F472B6',
    unlockRequirementText: 'Pocket 20 balls or win 2 matches',
    requiredBalls: 20,
    requiredWins: 2,
  },
  {
    id: 'royal-gold',
    name: 'Royal Gold Master',
    subtitle: 'Grandmaster Pro Spec',
    powerMultiplier: 1.16,
    aimLength: 2.28,
    spinControl: 1.35,
    shotTimerSec: 45,
    shaftColor: '#FFF0CE',
    buttColor: '#3E1C0E',
    wrapColor: '#1C0E07',
    accentColor: '#FBBF24',
    unlockRequirementText: 'Pocket 35 balls or win 4 matches',
    requiredBalls: 35,
    requiredWins: 4,
  },
];

const STATS_KEY = 'majlis_pool_career_v1';
const EQUIPPED_KEY = 'majlis_pool_equipped_cue_v1';

export function loadPoolCareerStats(): PoolCareerStats {
  try {
    const raw = localStorage.getItem(STATS_KEY);
    if (!raw) return { ballsPocketed: 0, wins: 0 };
    const parsed = JSON.parse(raw) as Partial<PoolCareerStats>;
    return {
      ballsPocketed: Math.max(0, Number(parsed.ballsPocketed) || 0),
      wins: Math.max(0, Number(parsed.wins) || 0),
    };
  } catch {
    return { ballsPocketed: 0, wins: 0 };
  }
}

export function savePoolCareerStats(stats: PoolCareerStats): void {
  try {
    localStorage.setItem(STATS_KEY, JSON.stringify(stats));
  } catch {
    // ignore storage errors
  }
}

export function isCueUnlocked(cue: CueStickSpec, stats: PoolCareerStats): boolean {
  if (cue.requiredBalls === 0 && cue.requiredWins === 0) return true;
  return stats.ballsPocketed >= cue.requiredBalls || stats.wins >= cue.requiredWins;
}

export function loadEquippedCueId(stats: PoolCareerStats): string {
  try {
    const saved = localStorage.getItem(EQUIPPED_KEY);
    const cue = CUE_ARMORY.find((c) => c.id === saved);
    if (cue && isCueUnlocked(cue, stats)) return cue.id;
  } catch {
    // ignore
  }
  return CUE_ARMORY[0].id;
}

export function saveEquippedCueId(id: string): void {
  try {
    localStorage.setItem(EQUIPPED_KEY, id);
  } catch {
    // ignore
  }
}
