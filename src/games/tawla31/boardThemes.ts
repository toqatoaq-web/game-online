export type BuiltinBoardThemeId =
  | 'walnut'
  | 'rosewood'
  | 'roseMarble'
  | 'lapisBlue'
  | 'emeraldMarble';

export type Tawla31BoardThemeId = BuiltinBoardThemeId | `custom:${string}`;

export interface CropRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface CheckerPalette {
  p0Stops: [string, string, string, string]; // Ivory pearl gradient
  p0Border: string;
  p0Text: string;
  p1Stops: [string, string, string, string]; // Burgundy / Navy / Black / Obsidian
  p1Border: string;
  p1Text: string;
  crownAccent: string;
  hasCrown: boolean;
}

export interface Tawla31BoardPreset {
  id: BuiltinBoardThemeId;
  nameEn: string;
  nameAr: string;
  subtitle: string;
  swatchColor: string;
  frameBg: string;
  bedBg: string;
  marbleTint: string;
  lightTriStops: [string, string, string];
  darkTriStops: [string, string, string];
  imageUrl?: string;
  crops?: {
    leftBed: CropRect;
    bar: CropRect;
    rightBed: CropRect;
    topFrame: CropRect;
    botFrame: CropRect;
  };
  checkers: CheckerPalette;
}

export interface CustomTawlaBoard {
  id: string;
  name: string;
  dataUrl: string;
  createdAt: number;
}

const CUSTOM_BOARDS_KEY = 'majlis_tawla31_custom_boards_v1';
const ACTIVE_BOARD_THEME_KEY = 'majlis_tawla31_active_board_theme_v1';

export const BUILTIN_BOARD_PRESETS: Tawla31BoardPreset[] = [
  {
    id: 'roseMarble',
    nameEn: 'Rose Pink Marble',
    nameAr: 'رخام وردي ملكي',
    subtitle: 'Walnut floral pearl inlay & burgundy crown checkers',
    swatchColor: '#E9B9C0',
    frameBg: 'linear-gradient(145deg, #6E3921 0%, #3E1C0D 50%, #582A16 100%)',
    bedBg: 'linear-gradient(160deg, #F6DCE0 0%, #E7BCC3 48%, #D8A4AE 100%)',
    marbleTint: 'rgba(180, 95, 110, 0.28)',
    lightTriStops: ['#FFFDFB', '#F2E7E4', '#E5D3D0'],
    darkTriStops: ['#E5C158', '#C69732', '#9D711A'],
    imageUrl: '/assets/aistudio/Gemini_Generated_Image_225b95d41db6b153_9ae1495e.jpeg',
    crops: {
      leftBed: { x0: 0.130, y0: 0.140, x1: 0.402, y1: 0.863 },
      bar: { x0: 0.402, y0: 0.140, x1: 0.456, y1: 0.863 },
      rightBed: { x0: 0.456, y0: 0.140, x1: 0.731, y1: 0.863 },
      topFrame: { x0: 0.130, y0: 0.056, x1: 0.731, y1: 0.128 },
      botFrame: { x0: 0.130, y0: 0.874, x1: 0.731, y1: 0.946 },
    },
    checkers: {
      p0Stops: ['#FFFFFF', '#F7EEDB', '#DEC9A4', '#AC8C56'],
      p0Border: '#9F7C3E',
      p0Text: '#4A2B14',
      p1Stops: ['#9F3B52', '#64172B', '#420B19', '#25040C'],
      p1Border: '#D4AF37',
      p1Text: '#FDE68A',
      crownAccent: '#F3D27A',
      hasCrown: true,
    },
  },
  {
    id: 'lapisBlue',
    nameEn: 'Royal Lapis Blue',
    nameAr: 'رخام أزرق لازوردي',
    subtitle: 'Burl walnut gold inlay & navy crown checkers',
    swatchColor: '#1E40AF',
    frameBg: 'linear-gradient(145deg, #3D2414 0%, #1B0F08 50%, #2D190C 100%)',
    bedBg: 'linear-gradient(155deg, #2753A8 0%, #153175 50%, #0C1F52 100%)',
    marbleTint: 'rgba(212, 175, 55, 0.34)',
    lightTriStops: ['#FFFFFF', '#EEF2F7', '#D6DCE6'],
    darkTriStops: ['#ECC963', '#C99B32', '#9A6F18'],
    imageUrl: '/assets/aistudio/Gemini_Generated_Image_6d6bf40f27ab1ec4_49d244a5.jpeg',
    crops: {
      leftBed: { x0: 0.155, y0: 0.135, x1: 0.407, y1: 0.868 },
      bar: { x0: 0.407, y0: 0.135, x1: 0.460, y1: 0.868 },
      rightBed: { x0: 0.460, y0: 0.135, x1: 0.712, y1: 0.868 },
      topFrame: { x0: 0.155, y0: 0.054, x1: 0.712, y1: 0.125 },
      botFrame: { x0: 0.155, y0: 0.878, x1: 0.712, y1: 0.949 },
    },
    checkers: {
      p0Stops: ['#FFFFFF', '#F6EEDC', '#DCC7A2', '#A88A55'],
      p0Border: '#A3803D',
      p0Text: '#1E293B',
      p1Stops: ['#4567B8', '#1E3A8A', '#112257', '#071133'],
      p1Border: '#E5C158',
      p1Text: '#FDE68A',
      crownAccent: '#F3D27A',
      hasCrown: true,
    },
  },
  {
    id: 'emeraldMarble',
    nameEn: 'Emerald Marble & Ebony',
    nameAr: 'رخام أخضر زمردي',
    subtitle: 'Espresso walnut gold inlay & black-gold crown checkers',
    swatchColor: '#0F4C3A',
    frameBg: 'linear-gradient(145deg, #3A2213 0%, #190D06 50%, #2B170B 100%)',
    bedBg: 'linear-gradient(160deg, #16483A 0%, #0C2F26 52%, #071E18 100%)',
    marbleTint: 'rgba(167, 243, 208, 0.22)',
    lightTriStops: ['#FFFDF8', '#EFE8DA', '#DDD1B8'],
    darkTriStops: ['#E7C460', '#C39430', '#8F6714'],
    imageUrl: '/assets/aistudio/Gemini_Generated_Image_d7fb5f3c32c4d566_3abb7ed4.jpeg',
    crops: {
      leftBed: { x0: 0.250, y0: 0.143, x1: 0.456, y1: 0.858 },
      bar: { x0: 0.456, y0: 0.143, x1: 0.502, y1: 0.858 },
      rightBed: { x0: 0.502, y0: 0.143, x1: 0.710, y1: 0.858 },
      topFrame: { x0: 0.250, y0: 0.068, x1: 0.710, y1: 0.132 },
      botFrame: { x0: 0.250, y0: 0.868, x1: 0.710, y1: 0.932 },
    },
    checkers: {
      p0Stops: ['#FFFFFF', '#F7EEDC', '#DDCA9F', '#A88A55'],
      p0Border: '#A3803D',
      p0Text: '#1C1917',
      p1Stops: ['#475569', '#1E242B', '#0E1216', '#030406'],
      p1Border: '#E5C158',
      p1Text: '#FDE68A',
      crownAccent: '#F3D27A',
      hasCrown: true,
    },
  },
  {
    id: 'walnut',
    nameEn: 'Classic Walnut Wood',
    nameAr: 'خشب جوز كلاسيكي',
    subtitle: 'Carved walnut frame & ivory-ebony marquetry',
    swatchColor: '#8B5A2B',
    frameBg: 'linear-gradient(145deg, #4B2B17 0%, #261308 45%, #3C200E 100%)',
    bedBg: 'linear-gradient(180deg, #B99364 0%, #9E784B 50%, #B48D5E 100%)',
    marbleTint: 'rgba(255, 255, 255, 0.08)',
    lightTriStops: ['#FFFDF9', '#EFE8DA', '#E4D7C1'],
    darkTriStops: ['#2A180E', '#1A0E07', '#2E1A0F'],
    checkers: {
      p0Stops: ['#FFFFFF', '#F4EBD9', '#D8C5A0', '#A68A57'],
      p0Border: '#8D6E3D',
      p0Text: '#0F172A',
      p1Stops: ['#64748B', '#1E293B', '#0F172A', '#020617'],
      p1Border: '#475569',
      p1Text: '#FDE68A',
      crownAccent: '#94A3B8',
      hasCrown: false,
    },
  },
  {
    id: 'rosewood',
    nameEn: 'Mahogany Rosewood',
    nameAr: 'خشب وردي فاخر',
    subtitle: 'Deep crimson mahogany wood & mother-of-pearl',
    swatchColor: '#7F2B20',
    frameBg: 'linear-gradient(145deg, #5F231A 0%, #2D0D09 45%, #4A1811 100%)',
    bedBg: 'linear-gradient(180deg, #C39E72 0%, #A47E54 50%, #BC966A 100%)',
    marbleTint: 'rgba(255, 255, 255, 0.08)',
    lightTriStops: ['#FFFDF9', '#EFE8DA', '#E4D7C1'],
    darkTriStops: ['#32100C', '#1F0806', '#35120D'],
    checkers: {
      p0Stops: ['#FFFFFF', '#F4EBD9', '#D8C5A0', '#A68A57'],
      p0Border: '#8D6E3D',
      p0Text: '#0F172A',
      p1Stops: ['#64748B', '#1E293B', '#0F172A', '#020617'],
      p1Border: '#475569',
      p1Text: '#FDE68A',
      crownAccent: '#94A3B8',
      hasCrown: false,
    },
  },
];

export function loadActiveBoardThemeId(): Tawla31BoardThemeId {
  try {
    const saved = localStorage.getItem(ACTIVE_BOARD_THEME_KEY);
    if (saved) return saved as Tawla31BoardThemeId;
  } catch {
    // ignore storage failures
  }
  return 'roseMarble';
}

export function saveActiveBoardThemeId(id: Tawla31BoardThemeId) {
  try {
    localStorage.setItem(ACTIVE_BOARD_THEME_KEY, id);
  } catch {
    // ignore
  }
}

export function loadCustomTawlaBoards(): CustomTawlaBoard[] {
  try {
    const raw = localStorage.getItem(CUSTOM_BOARDS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCustomTawlaBoards(list: CustomTawlaBoard[]) {
  try {
    localStorage.setItem(CUSTOM_BOARDS_KEY, JSON.stringify(list));
  } catch {
    // ignore storage quota error cleanly
  }
}

/**
 * Downscales & compresses an uploaded image into a compact data URL so
 * custom boards persist cleanly in localStorage across reloads & offline use.
 */
export async function processCustomBoardUpload(file: File): Promise<CustomTawlaBoard> {
  const rawUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.readAsDataURL(file);
  });

  const optimizedUrl = await new Promise<string>((resolve) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 1400;
      const ratio = Math.min(1, maxDim / Math.max(img.width, img.height));
      const w = Math.max(1, Math.round(img.width * ratio));
      const h = Math.max(1, Math.round(img.height * ratio));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(rawUrl);
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      resolve(canvas.toDataURL('image/jpeg', 0.84));
    };
    img.onerror = () => resolve(rawUrl);
    img.src = rawUrl;
  });

  const cleanName = file.name.replace(/\.[^.]+$/, '').slice(0, 22) || 'Custom Board';
  return {
    id: `${Date.now()}`,
    name: cleanName,
    dataUrl: optimizedUrl,
    createdAt: Date.now(),
  };
}
