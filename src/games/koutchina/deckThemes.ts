import { KoutchinaDeckId } from './types';

export interface KoutchinaDeckTheme {
  id: KoutchinaDeckId;
  nameAr: string;
  nameEn: string;
  subtitle: string;
  isDarkFace: boolean;
  faceBg: string;
  faceBorder: string;
  spadeClubColor: string;
  heartDiamondColor: string;
  accentGold: string;
  accentSecondary: string;
  backBg: string;
  backBorder: string;
  feltGradient: string;
}

const DECK_STORAGE_KEY = 'koutchina_deck_style_v1';

export const KOUTCHINA_DECK_THEMES: KoutchinaDeckTheme[] = [
  {
    id: 'sovereignNavy',
    nameAr: 'الكلاسيك الملكي (Navy & Crimson)',
    nameEn: 'Sovereign Royal',
    subtitle: 'كحلي ملكي · أحمر قرمزي · ذهب ٢٤',
    isDarkFace: false,
    faceBg: '#FCFBF7',
    faceBorder: '#D4AF37',
    spadeClubColor: '#111827',
    heartDiamondColor: '#991B1B',
    accentGold: '#D4AF37',
    accentSecondary: '#1E3A8A',
    backBg: '#0E1C36',
    backBorder: '#D4AF37',
    feltGradient:
      'radial-gradient(ellipse at 50% 45%, #124E36 0%, #092C1E 62%, #05160F 100%)',
  },
  {
    id: 'cyberpunk',
    nameAr: 'نيون سايبر بانك (Cyberpunk)',
    nameEn: 'Cyberpunk Neon Tech',
    subtitle: 'كربون داكن · سيان وماجنتا نيون',
    isDarkFace: true,
    faceBg: '#0B1020',
    faceBorder: '#00F0FF',
    spadeClubColor: '#38BDF8',
    heartDiamondColor: '#F472B6',
    accentGold: '#00F0FF',
    accentSecondary: '#E83AFF',
    backBg: '#070B16',
    backBorder: '#00F0FF',
    feltGradient:
      'radial-gradient(ellipse at 50% 45%, #15193B 0%, #0A0D1E 65%, #050711 100%)',
  },
  {
    id: 'darkFantasy',
    nameAr: 'أسطوري داكن (Dark Fantasy)',
    nameEn: 'Dark Fantasy Mythic',
    subtitle: 'بردي عتيق · برونز قوطي وياقوت',
    isDarkFace: false,
    faceBg: '#EAE0CE',
    faceBorder: '#7C5E36',
    spadeClubColor: '#29201B',
    heartDiamondColor: '#881337',
    accentGold: '#B48A4E',
    accentSecondary: '#991B1B',
    backBg: '#19130F',
    backBorder: '#B48A4E',
    feltGradient:
      'radial-gradient(ellipse at 50% 45%, #2D181A 0%, #170C0E 65%, #0B0507 100%)',
  },
  {
    id: 'pharaonic',
    nameAr: 'الذهبي الفرعوني (Pharaonic)',
    nameEn: 'Pharaonic Royal Gold',
    subtitle: 'ذهب فرعوني · لازورد · جعران مجنح',
    isDarkFace: false,
    faceBg: '#DEC074',
    faceBorder: '#16356B',
    spadeClubColor: '#0F254D',
    heartDiamondColor: '#9A251B',
    accentGold: '#F5D06B',
    accentSecondary: '#14B8A6',
    backBg: '#112954',
    backBorder: '#E5C158',
    feltGradient:
      'radial-gradient(ellipse at 50% 45%, #1A3A63 0%, #0C1E38 62%, #061020 100%)',
  },
  {
    id: 'luxuryNoir',
    nameAr: 'نوار أسود وذهب ٢٤ (Luxury Noir)',
    nameEn: 'Luxury Noir & 24K Gold',
    subtitle: 'أسود مطفي فاخر · نقوش آرت ديكو ذهبية',
    isDarkFace: true,
    faceBg: '#090A0D',
    faceBorder: '#E5C158',
    spadeClubColor: '#E5C158',
    heartDiamondColor: '#F59E0B',
    accentGold: '#E5C158',
    accentSecondary: '#FDE68A',
    backBg: '#07080B',
    backBorder: '#E5C158',
    feltGradient:
      'radial-gradient(ellipse at 50% 45%, #1E242B 0%, #0D1015 65%, #05070A 100%)',
  },
  {
    id: 'emeraldSunburst',
    nameAr: 'الزمرد الذهبي (Emerald Sunburst)',
    nameEn: 'Emerald & Gold Sunburst',
    subtitle: 'زمرد عميق · أشعة شمسية ذهبية',
    isDarkFace: false,
    faceBg: '#FAF7EE',
    faceBorder: '#0F5132',
    spadeClubColor: '#0B3B28',
    heartDiamondColor: '#B91C1C',
    accentGold: '#D4AF37',
    accentSecondary: '#0F5132',
    backBg: '#0A3B2B',
    backBorder: '#D4AF37',
    feltGradient:
      'radial-gradient(ellipse at 50% 45%, #0E5A3E 0%, #073322 65%, #041A12 100%)',
  },
];

export function loadSelectedKoutchinaDeck(): KoutchinaDeckId {
  try {
    const val = localStorage.getItem(DECK_STORAGE_KEY) as KoutchinaDeckId | null;
    if (val && KOUTCHINA_DECK_THEMES.some((d) => d.id === val)) {
      return val;
    }
  } catch {
    // ignore storage access errors
  }
  return 'sovereignNavy';
}

export function saveSelectedKoutchinaDeck(id: KoutchinaDeckId): void {
  try {
    localStorage.setItem(DECK_STORAGE_KEY, id);
  } catch {
    // ignore quota errors
  }
}

export function getDeckTheme(id: KoutchinaDeckId): KoutchinaDeckTheme {
  return (
    KOUTCHINA_DECK_THEMES.find((d) => d.id === id) || KOUTCHINA_DECK_THEMES[0]
  );
}
