import { useEffect, useState } from 'react';

export type TableFeltId = 'emerald' | 'blue' | 'burgundy' | 'obsidian';
export type DiceSkinId = 'ivory' | 'gold' | 'crystal';
export type VictoryFxId = 'fireworks' | 'coins' | 'crowns';

export interface TableFeltSpec {
  id: TableFeltId;
  nameAr: string;
  nameEn: string;
  centerHex: string;
  edgeHex: string;
  midHex: string;
  rimHex: string;
  innerBorderHex: string;
  previewCss: string;
  tableCss: string;
}

export interface DiceSkinSpec {
  id: DiceSkinId;
  nameAr: string;
  nameEn: string;
  subtitle: string;
  swatchCss: string;
}

export interface VictoryFxSpec {
  id: VictoryFxId;
  nameAr: string;
  nameEn: string;
  icon: string;
}

const FELT_STORAGE_KEY = 'app_table_felt';
const DICE_STORAGE_KEY = 'app_dice_skin';
const VICTORY_FX_STORAGE_KEY = 'app_victory_fx';
const COSMETICS_EVENT = 'majlis-cosmetics-changed';

export const TABLE_FELT_PRESETS: TableFeltSpec[] = [
  {
    id: 'emerald',
    nameAr: 'أخضر كلاسيكي',
    nameEn: 'Classic Tournament Emerald',
    centerHex: '#0d5c36',
    midHex: '#0a4a2b',
    edgeHex: '#073b22',
    rimHex: '#15803d',
    innerBorderHex: 'rgba(52, 211, 153, 0.35)',
    previewCss: 'radial-gradient(circle at 35% 35%, #127545 0%, #0d5c36 55%, #073b22 100%)',
    tableCss: 'radial-gradient(circle at 50% 45%, #0d5c36 0%, #0a4a2b 58%, #073b22 100%)',
  },
  {
    id: 'blue',
    nameAr: 'أزرق بطولات',
    nameEn: 'Pro Championship Blue',
    centerHex: '#0e4d82',
    midHex: '#0b3d69',
    edgeHex: '#082f52',
    rimHex: '#2563eb',
    innerBorderHex: 'rgba(96, 165, 250, 0.38)',
    previewCss: 'radial-gradient(circle at 35% 35%, #1665a8 0%, #0e4d82 55%, #082f52 100%)',
    tableCss: 'radial-gradient(circle at 50% 45%, #0e4d82 0%, #0b3d69 58%, #082f52 100%)',
  },
  {
    id: 'burgundy',
    nameAr: 'عنابي ملكي',
    nameEn: 'Royal Burgundy',
    centerHex: '#6b1426',
    midHex: '#520e1c',
    edgeHex: '#3d0914',
    rimHex: '#9f1239',
    innerBorderHex: 'rgba(251, 113, 133, 0.32)',
    previewCss: 'radial-gradient(circle at 35% 35%, #881b32 0%, #6b1426 55%, #3d0914 100%)',
    tableCss: 'radial-gradient(circle at 50% 45%, #6b1426 0%, #520e1c 58%, #3d0914 100%)',
  },
  {
    id: 'obsidian',
    nameAr: 'أسود فاخر',
    nameEn: 'Luxury Obsidian Noir',
    centerHex: '#1e2229',
    midHex: '#14171c',
    edgeHex: '#0b0d10',
    rimHex: '#d4af37',
    innerBorderHex: 'rgba(212, 175, 55, 0.55)',
    previewCss: 'radial-gradient(circle at 35% 35%, #2a303a 0%, #1e2229 55%, #0b0d10 100%)',
    tableCss: 'radial-gradient(circle at 50% 45%, #1e2229 0%, #14171c 58%, #0b0d10 100%)',
  },
];

export const DICE_SKIN_PRESETS: DiceSkinSpec[] = [
  {
    id: 'ivory',
    nameAr: 'عاجي كلاسيكي',
    nameEn: 'Classic Ivory',
    subtitle: 'عاجي مصقول · نقاط حمراء لـ 1 و 6',
    swatchCss: 'linear-gradient(145deg, #fffef9 0%, #f8f5ec 60%, #dfd5be 100%)',
  },
  {
    id: 'gold',
    nameAr: 'ذهبي ملكي',
    nameEn: '24K Royal Gold',
    subtitle: 'ذهب عيار 24 · لمعة ملكية ونقاط ياقوتية',
    swatchCss: 'linear-gradient(135deg, #fce38a 0%, #d4af37 52%, #997a15 100%)',
  },
  {
    id: 'crystal',
    nameAr: 'كريستال مضيء',
    nameEn: 'Luminous Crystal',
    subtitle: 'زجاج ياقوتي مضيء · نقاط ذهبية متوهجة',
    swatchCss: 'linear-gradient(135deg, rgba(56,189,248,0.65) 0%, rgba(14,165,233,0.45) 55%, rgba(3,105,161,0.75) 100%)',
  },
];

export const VICTORY_FX_PRESETS: VictoryFxSpec[] = [
  {
    id: 'fireworks',
    nameAr: 'ألعاب نارية',
    nameEn: 'Fireworks Burst',
    icon: '🎆',
  },
  {
    id: 'coins',
    nameAr: 'عملات ذهبية',
    nameEn: 'Golden Coins Shower',
    icon: '🪙',
  },
  {
    id: 'crowns',
    nameAr: 'تاج ملكي',
    nameEn: 'Royal Crown Shower',
    icon: '👑',
  },
];

// Subtle SVG fabric grain background URI (zero external downloads)
export const WOVEN_BAIZE_GRAIN_CSS =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='6' height='6'%3E%3Crect width='6' height='6' fill='none'/%3E%3Ccircle cx='1.5' cy='1.5' r='0.6' fill='rgba(255,255,255,0.035)'/%3E%3Ccircle cx='4.5' cy='4.5' r='0.6' fill='rgba(0,0,0,0.06)'/%3E%3C/svg%3E\")";

function readStorage(key: string): string | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

function writeStorage(key: string, val: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, val);
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(COSMETICS_EVENT));
    }
  } catch {
    // ignore storage errors
  }
}

export function loadTableFeltId(): TableFeltId {
  const raw = readStorage(FELT_STORAGE_KEY);
  return TABLE_FELT_PRESETS.some((p) => p.id === raw) ? (raw as TableFeltId) : 'emerald';
}

export function saveTableFeltId(id: TableFeltId): void {
  writeStorage(FELT_STORAGE_KEY, id);
}

export function getTableFeltSpec(id: TableFeltId): TableFeltSpec {
  return TABLE_FELT_PRESETS.find((p) => p.id === id) || TABLE_FELT_PRESETS[0];
}

export function loadDiceSkinId(): DiceSkinId {
  const raw = readStorage(DICE_STORAGE_KEY);
  return DICE_SKIN_PRESETS.some((p) => p.id === raw) ? (raw as DiceSkinId) : 'ivory';
}

export function saveDiceSkinId(id: DiceSkinId): void {
  writeStorage(DICE_STORAGE_KEY, id);
}

export function loadVictoryFxId(): VictoryFxId {
  const raw = readStorage(VICTORY_FX_STORAGE_KEY);
  return VICTORY_FX_PRESETS.some((p) => p.id === raw) ? (raw as VictoryFxId) : 'fireworks';
}

export function saveVictoryFxId(id: VictoryFxId): void {
  writeStorage(VICTORY_FX_STORAGE_KEY, id);
}

export function useCosmeticsPreferences() {
  const [tableFeltId, setTableFeltId] = useState<TableFeltId>(() => loadTableFeltId());
  const [diceSkinId, setDiceSkinId] = useState<DiceSkinId>(() => loadDiceSkinId());
  const [victoryFxId, setVictoryFxId] = useState<VictoryFxId>(() => loadVictoryFxId());

  useEffect(() => {
    const sync = () => {
      setTableFeltId(loadTableFeltId());
      setDiceSkinId(loadDiceSkinId());
      setVictoryFxId(loadVictoryFxId());
    };
    window.addEventListener(COSMETICS_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(COSMETICS_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  return {
    tableFeltId,
    tableFelt: getTableFeltSpec(tableFeltId),
    setTableFeltId: (id: TableFeltId) => {
      setTableFeltId(id);
      saveTableFeltId(id);
    },
    diceSkinId,
    setDiceSkinId: (id: DiceSkinId) => {
      setDiceSkinId(id);
      saveDiceSkinId(id);
    },
    victoryFxId,
    setVictoryFxId: (id: VictoryFxId) => {
      setVictoryFxId(id);
      saveVictoryFxId(id);
    },
  };
}
