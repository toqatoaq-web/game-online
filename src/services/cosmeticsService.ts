import { useEffect, useState } from 'react';

export type TableFeltId = 'emerald' | 'blue' | 'burgundy' | 'obsidian';
export type DiceSkinId =
  | 'rosePearl'
  | 'lapisOctagon'
  | 'emeraldPrism'
  | 'walnutBrass'
  | 'mahoganyCrown';
export type VictoryFxId = 'fireworks' | 'coins' | 'crowns';
export type HandFeatureGameId = 'koutchina' | 'chess' | 'domino';
export type HandPreferences = Record<HandFeatureGameId, boolean>;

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
  shapeRadius: string;
  clipPath?: string;
  faceBg: string;
  faceBorder: string;
  faceShadow: string;
  innerRingBorder?: string;
  innerRingRadius?: string;
  hasCornerStuds?: boolean;
  cornerStudColor?: string;
  pipAccentBg: string;
  pipNormalBg: string;
  pipShadow: string;
  swatchBorderColor: string;
  swatchPipColor: string;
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
const HAND_PREFS_STORAGE_KEY = 'app_hand_feature_prefs_v1';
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
    id: 'rosePearl',
    nameAr: 'لؤلؤة وردية دائرية',
    nameEn: 'Rose Pearl Cushion',
    subtitle: 'يناسب الرخام الوردي · حواف دائرية ناعمة ونقاط ياقوتية',
    swatchCss: 'radial-gradient(circle at 35% 30%, #fff7f8 0%, #f5d8de 58%, #d69ca8 100%)',
    shapeRadius: '34%',
    faceBg: 'radial-gradient(circle at 32% 28%, #fffafb 0%, #f7dfe4 56%, #d9a7b2 100%)',
    faceBorder: '1.5px solid rgba(159, 59, 82, 0.55)',
    faceShadow:
      '0 6px 14px rgba(0,0,0,0.45), inset 0 2px 3px rgba(255,255,255,0.95), inset 0 -3px 5px rgba(136,19,55,0.28)',
    innerRingBorder: '1px solid rgba(212, 175, 55, 0.55)',
    innerRingRadius: '30%',
    pipAccentBg: 'radial-gradient(circle at 35% 35%, #fb7185 0%, #9f1239 85%, #4c0519 100%)',
    pipNormalBg: 'radial-gradient(circle at 35% 35%, #64172b 0%, #2b0711 100%)',
    pipShadow: 'inset 0 1px 1.5px rgba(0,0,0,0.75), 0 0.75px 0 rgba(255,255,255,0.85)',
    swatchBorderColor: 'rgba(212, 175, 55, 0.75)',
    swatchPipColor: '#9f1239',
  },
  {
    id: 'lapisOctagon',
    nameAr: 'لازورد مثمّن',
    nameEn: 'Lapis Octagon Gem',
    subtitle: 'يناسب الرخام الأزرق · قصّة مثمنة فاخرة بإطار ذهبي',
    swatchCss: 'linear-gradient(135deg, #2b59b5 0%, #16337a 55%, #091742 100%)',
    shapeRadius: '10%',
    clipPath:
      'polygon(24% 0%, 76% 0%, 100% 24%, 100% 76%, 76% 100%, 24% 100%, 0% 76%, 0% 24%)',
    faceBg: 'linear-gradient(145deg, #3264c4 0%, #183680 54%, #0a1b4a 100%)',
    faceBorder: '1.5px solid #e5c158',
    faceShadow:
      '0 6px 14px rgba(3, 12, 40, 0.65), inset 0 2px 3px rgba(191, 219, 254, 0.45), inset 0 -3px 5px rgba(4, 11, 35, 0.75)',
    innerRingBorder: '1px solid rgba(236, 201, 99, 0.55)',
    innerRingRadius: '18%',
    pipAccentBg: 'radial-gradient(circle at 35% 35%, #fef9c3 0%, #f59e0b 80%, #92400e 100%)',
    pipNormalBg: 'radial-gradient(circle at 35% 35%, #ffffff 0%, #dbeafe 85%, #93c5fd 100%)',
    pipShadow: '0 0 5px rgba(253, 224, 71, 0.7), inset 0 -1px 1px rgba(15, 23, 42, 0.5)',
    swatchBorderColor: '#e5c158',
    swatchPipColor: '#fde047',
  },
  {
    id: 'emeraldPrism',
    nameAr: 'زمرد مشطوف الزوايا',
    nameEn: 'Emerald Bevel Prism',
    subtitle: 'يناسب الرخام الزمردي · حواف مشطوفة مع إطار ماسي',
    swatchCss: 'linear-gradient(145deg, #1b5e4a 0%, #0d362a 55%, #051712 100%)',
    shapeRadius: '6px',
    clipPath:
      'polygon(16% 0%, 84% 0%, 100% 16%, 100% 84%, 84% 100%, 16% 100%, 0% 84%, 0% 16%)',
    faceBg: 'linear-gradient(145deg, #1c624d 0%, #0d382b 56%, #051a14 100%)',
    faceBorder: '1.5px solid rgba(167, 243, 208, 0.65)',
    faceShadow:
      '0 6px 14px rgba(0,0,0,0.6), inset 0 2px 3px rgba(167, 243, 208, 0.35), inset 0 -3px 5px rgba(2, 16, 12, 0.85)',
    innerRingBorder: '1px dashed rgba(212, 175, 55, 0.62)',
    innerRingRadius: '8px',
    pipAccentBg: 'radial-gradient(circle at 35% 35%, #fef08a 0%, #eab308 80%, #854d0e 100%)',
    pipNormalBg: 'radial-gradient(circle at 35% 35%, #ecfdf5 0%, #6ee7b7 82%, #059669 100%)',
    pipShadow: '0 0 4px rgba(110, 231, 183, 0.55), inset 0 1px 1px rgba(0,0,0,0.6)',
    swatchBorderColor: '#6ee7b7',
    swatchPipColor: '#fde047',
  },
  {
    id: 'walnutBrass',
    nameAr: 'جوز نحاسي مربع',
    nameEn: 'Walnut Brass Square',
    subtitle: 'يناسب خشب الجوز · زوايا مربعة مرصعة بمسامير نحاسية',
    swatchCss: 'linear-gradient(145deg, #a67847 0%, #694220 55%, #381e0b 100%)',
    shapeRadius: '4px',
    faceBg: 'linear-gradient(145deg, #9c6f40 0%, #643d1d 55%, #361c0a 100%)',
    faceBorder: '1.5px solid #d4af37',
    faceShadow:
      '0 6px 14px rgba(0,0,0,0.58), inset 0 1.5px 2px rgba(245, 208, 169, 0.45), inset 0 -3px 5px rgba(25, 10, 2, 0.78)',
    hasCornerStuds: true,
    cornerStudColor: '#f3d27a',
    pipAccentBg: 'radial-gradient(circle at 35% 35%, #fef08a 0%, #d97706 85%, #78350f 100%)',
    pipNormalBg: 'radial-gradient(circle at 35% 35%, #fffdf7 0%, #f4ebd9 75%, #c7b089 100%)',
    pipShadow: 'inset 0 1px 1.5px rgba(45, 20, 5, 0.75), 0 0.75px 0 rgba(255, 236, 179, 0.5)',
    swatchBorderColor: '#d4af37',
    swatchPipColor: '#fffdf7',
  },
  {
    id: 'mahoganyCrown',
    nameAr: 'ماهوغني مقوّس ملكي',
    nameEn: 'Mahogany Crown Shield',
    subtitle: 'يناسب الخشب الوردي · شكل مقوّس مزخرف ونقاط عاجية',
    swatchCss: 'linear-gradient(145deg, #8b2d22 0%, #52130c 55%, #2a0704 100%)',
    shapeRadius: '28% / 14%',
    faceBg: 'linear-gradient(145deg, #8d2f23 0%, #53140d 54%, #2b0704 100%)',
    faceBorder: '1.5px solid #f3d27a',
    faceShadow:
      '0 6px 14px rgba(0,0,0,0.6), inset 0 2px 3px rgba(254, 202, 202, 0.35), inset 0 -3px 5px rgba(20, 2, 0, 0.85)',
    innerRingBorder: '1px solid rgba(243, 210, 122, 0.6)',
    innerRingRadius: '22% / 10%',
    hasCornerStuds: true,
    cornerStudColor: '#fde68a',
    pipAccentBg: 'radial-gradient(circle at 35% 35%, #fef3c7 0%, #f59e0b 80%, #b45309 100%)',
    pipNormalBg: 'radial-gradient(circle at 35% 35%, #fffef9 0%, #f5e9d6 80%, #d4be98 100%)',
    pipShadow: 'inset 0 1px 1.5px rgba(60, 10, 5, 0.75), 0 0.75px 0 rgba(255, 224, 178, 0.45)',
    swatchBorderColor: '#f3d27a',
    swatchPipColor: '#fef3c7',
  },
];

export function getDiceSkinSpec(id: DiceSkinId): DiceSkinSpec {
  return DICE_SKIN_PRESETS.find((p) => p.id === id) || DICE_SKIN_PRESETS[0];
}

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
  if (raw === 'ivory') return 'rosePearl';
  if (raw === 'gold') return 'walnutBrass';
  if (raw === 'crystal') return 'lapisOctagon';
  return DICE_SKIN_PRESETS.some((p) => p.id === raw) ? (raw as DiceSkinId) : 'rosePearl';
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

const DEFAULT_HAND_PREFS: HandPreferences = {
  koutchina: true,
  chess: true,
  domino: true,
};

export function loadHandPreferences(): HandPreferences {
  const raw = readStorage(HAND_PREFS_STORAGE_KEY);
  if (!raw) return { ...DEFAULT_HAND_PREFS };
  try {
    const parsed = JSON.parse(raw) as Partial<HandPreferences>;
    return {
      koutchina: typeof parsed.koutchina === 'boolean' ? parsed.koutchina : true,
      chess: typeof parsed.chess === 'boolean' ? parsed.chess : true,
      domino: typeof parsed.domino === 'boolean' ? parsed.domino : true,
    };
  } catch {
    return { ...DEFAULT_HAND_PREFS };
  }
}

export function saveHandPreference(gameId: HandFeatureGameId, enabled: boolean): HandPreferences {
  const next: HandPreferences = {
    ...loadHandPreferences(),
    [gameId]: enabled,
  };
  writeStorage(HAND_PREFS_STORAGE_KEY, JSON.stringify(next));
  return next;
}

export function useCosmeticsPreferences() {
  const [tableFeltId, setTableFeltId] = useState<TableFeltId>(() => loadTableFeltId());
  const [diceSkinId, setDiceSkinId] = useState<DiceSkinId>(() => loadDiceSkinId());
  const [victoryFxId, setVictoryFxId] = useState<VictoryFxId>(() => loadVictoryFxId());
  const [handPreferences, setHandPreferences] = useState<HandPreferences>(() =>
    loadHandPreferences()
  );

  useEffect(() => {
    const sync = () => {
      setTableFeltId(loadTableFeltId());
      setDiceSkinId(loadDiceSkinId());
      setVictoryFxId(loadVictoryFxId());
      setHandPreferences(loadHandPreferences());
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
    handPreferences,
    setHandEnabled: (gameId: HandFeatureGameId, enabled: boolean) => {
      const next = saveHandPreference(gameId, enabled);
      setHandPreferences(next);
    },
  };
}
