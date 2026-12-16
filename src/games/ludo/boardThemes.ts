export type BuiltinLudoBoardId = 'classic' | 'pharaoh' | 'jewel' | 'steampunk';
export type LudoBoardThemeId = BuiltinLudoBoardId | `custom:${string}`;

export interface GridInsetBox {
  left: number;   // % from left edge of square board
  top: number;    // % from top edge of square board
  width: number;  // % width of 15x15 playable grid
  height: number; // % height of 15x15 playable grid
}

export interface LudoBoardPreset {
  id: BuiltinLudoBoardId;
  nameAr: string;
  nameEn: string;
  subtitle: string;
  imageUrl?: string;
  inset: GridInsetBox;
  frameAccent: string;
}

export interface CustomLudoBoard {
  id: string;
  name: string;
  dataUrl: string;
  insetPct: number; // uniform padding % from outer edge (default 10.5)
  createdAt: number;
}

export const LUDO_BOARD_STORAGE_KEY = 'ludo_selected_board';
const CUSTOM_FALLBACK_LS_KEY = 'ludo_custom_boards_fallback_v1';
const IDB_NAME = 'majlis_ludo_custom_boards_db';
const IDB_STORE = 'boards';

export const BUILTIN_LUDO_BOARDS: LudoBoardPreset[] = [
  {
    id: 'classic',
    nameAr: 'لوحة لودو الكلاسيكية',
    nameEn: 'Classic Ludo Club',
    subtitle: 'Traditional golden bezel & crisp marble tiles',
    inset: { left: 0, top: 0, width: 100, height: 100 },
    frameAccent: '#D4AF37',
  },
  {
    id: 'pharaoh',
    nameAr: 'الرقعة الفرعونية الملكية',
    nameEn: 'Pharaonic Gold & Marble',
    subtitle: 'Walnut hieroglyphs, carnelian, malachite & lapis lazuli',
    imageUrl: '/assets/aistudio/Gemini_Generated_Image_b879496d7dd160f2_15f7f430.jpeg',
    inset: { left: 10.16, top: 10.16, width: 79.68, height: 79.68 },
    frameAccent: '#E5C158',
  },
  {
    id: 'jewel',
    nameAr: 'رقعة الجواهر الملكية',
    nameEn: 'Cyber-Neon Jewel Realm',
    subtitle: 'Faceted neon crystals, crown, dragon, lion & phoenix',
    imageUrl: '/assets/aistudio/Gemini_Generated_Image_46a77f0d0596bc01_71c7e542.jpeg',
    inset: { left: 10.94, top: 10.74, width: 78.12, height: 78.52 },
    frameAccent: '#38BDF8',
  },
  {
    id: 'steampunk',
    nameAr: 'الرقعة الميكانيكية',
    nameEn: 'Steampunk Clockwork',
    subtitle: 'Riveted brass cogs, copper pressure gauges & clock dial',
    imageUrl: '/assets/aistudio/Gemini_Generated_Image_6c54246507c6409c_eb05ed63.jpeg',
    inset: { left: 10.35, top: 10.16, width: 79.3, height: 79.68 },
    frameAccent: '#D97706',
  },
];

export function loadSelectedLudoBoardId(): LudoBoardThemeId {
  try {
    const saved = localStorage.getItem(LUDO_BOARD_STORAGE_KEY);
    if (saved) return saved as LudoBoardThemeId;
  } catch {
    // ignore storage failures
  }
  return 'pharaoh';
}

export function saveSelectedLudoBoardId(id: LudoBoardThemeId): void {
  try {
    localStorage.setItem(LUDO_BOARD_STORAGE_KEY, id);
  } catch {
    // ignore
  }
}

function openBoardsDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function loadFallbackBoards(): CustomLudoBoard[] {
  try {
    const raw = localStorage.getItem(CUSTOM_FALLBACK_LS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveFallbackBoards(list: CustomLudoBoard[]): void {
  try {
    localStorage.setItem(CUSTOM_FALLBACK_LS_KEY, JSON.stringify(list));
  } catch {
    // ignore quota error
  }
}

export async function loadCustomLudoBoards(): Promise<CustomLudoBoard[]> {
  const db = await openBoardsDb();
  if (!db) return loadFallbackBoards();

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.getAll();
      req.onsuccess = () => {
        const items = (req.result as CustomLudoBoard[]) || [];
        items.sort((a, b) => b.createdAt - a.createdAt);
        resolve(items);
      };
      req.onerror = () => resolve(loadFallbackBoards());
    } catch {
      resolve(loadFallbackBoards());
    }
  });
}

export async function upsertCustomLudoBoard(board: CustomLudoBoard): Promise<void> {
  const db = await openBoardsDb();
  if (!db) {
    const cur = loadFallbackBoards().filter((b) => b.id !== board.id);
    saveFallbackBoards([board, ...cur].slice(0, 8));
    return;
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(board);
      tx.oncomplete = () => resolve();
      tx.onerror = () => {
        const cur = loadFallbackBoards().filter((b) => b.id !== board.id);
        saveFallbackBoards([board, ...cur].slice(0, 8));
        resolve();
      };
    } catch {
      resolve();
    }
  });
}

export async function deleteCustomLudoBoard(id: string): Promise<void> {
  const db = await openBoardsDb();
  if (!db) {
    saveFallbackBoards(loadFallbackBoards().filter((b) => b.id !== id));
    return;
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

/**
 * Optimizes a user-selected square Ludo board image so it renders smoothly
 * at high DPI and persists cleanly in IndexedDB.
 */
export async function processCustomLudoBoardFile(
  file: File,
  insetPct = 10.5
): Promise<CustomLudoBoard> {
  const rawUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.readAsDataURL(file);
  });

  const optimizedUrl = await new Promise<string>((resolve) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 1280;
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
      resolve(canvas.toDataURL('image/jpeg', 0.86));
    };
    img.onerror = () => resolve(rawUrl);
    img.src = rawUrl;
  });

  const cleanName = file.name.replace(/\.[^.]+$/, '').slice(0, 26) || 'لوحة مخصصة';
  return {
    id: `${Date.now()}`,
    name: cleanName,
    dataUrl: optimizedUrl,
    insetPct,
    createdAt: Date.now(),
  };
}
