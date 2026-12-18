import React, { useEffect, useState } from 'react';
import placeHandSrc from '../assets/images/realistic_hand_place_card_1797557061940.jpg';
import drawHandSrc from '../assets/images/realistic_hand_draw_card_1797557059382.jpg';
import { KoutchinaDeckId, PlayingCard } from '../games/koutchina/types';
import { PlayingCardView } from '../games/koutchina/PlayingCardView';

export interface CardHandCue {
  id: number;
  action: 'place' | 'draw';
  actor: 'self' | 'opponent';
  card?: PlayingCard;
  faceDown?: boolean;
}

interface Props {
  cue: CardHandCue | null;
  deckId: KoutchinaDeckId;
}

const processedCache = new Map<string, string>();
const inflightCache = new Map<string, Promise<string | null>>();

function removeChromaGreen(src: string): Promise<string | null> {
  const existing = processedCache.get(src);
  if (existing) return Promise.resolve(existing);

  const pending = inflightCache.get(src);
  if (pending) return pending;

  const task = new Promise<string | null>((resolve) => {
    if (typeof document === 'undefined') {
      resolve(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const size = 380;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, size, size);
        const frame = ctx.getImageData(0, 0, size, size);
        const data = frame.data;

        for (let i = 0; i < data.length; i += 4) {
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const maxRB = r > b ? r : b;
          const greenExcess = g - maxRB;

          if (g > 105 && greenExcess > 46) {
            data[i + 3] = 0;
          } else if (g > 72 && greenExcess > 14) {
            const alphaRatio = Math.max(0, Math.min(1, (46 - greenExcess) / 32));
            data[i + 3] = Math.round(255 * alphaRatio);
            // Suppress residual green spill along finger edges
            if (g > maxRB + 6) {
              data[i + 1] = maxRB + 6;
            }
          }
        }

        ctx.putImageData(frame, 0, 0);
        const cleanUrl = canvas.toDataURL('image/png');
        processedCache.set(src, cleanUrl);
        resolve(cleanUrl);
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });

  inflightCache.set(src, task);
  return task;
}

export const RealisticCardHandOverlay: React.FC<Props> = ({ cue, deckId }) => {
  const [placeUrl, setPlaceUrl] = useState<string | null>(() => processedCache.get(placeHandSrc) || null);
  const [drawUrl, setDrawUrl] = useState<string | null>(() => processedCache.get(drawHandSrc) || null);
  const [activeCue, setActiveCue] = useState<CardHandCue | null>(null);
  const [phase, setPhase] = useState<'enter' | 'reach' | 'retreat'>('enter');
  const [imgFailed, setImgFailed] = useState(false);

  // Pre-warm chroma-key extraction immediately so first move has zero latency
  useEffect(() => {
    let alive = true;
    void removeChromaGreen(placeHandSrc).then((url) => {
      if (alive && url) setPlaceUrl(url);
    });
    void removeChromaGreen(drawHandSrc).then((url) => {
      if (alive && url) setDrawUrl(url);
    });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!cue) return;
    setImgFailed(false);
    setActiveCue(cue);
    setPhase('enter');

    const t1 = window.setTimeout(() => setPhase('reach'), 24);
    const t2 = window.setTimeout(() => setPhase('retreat'), 380);
    const t3 = window.setTimeout(() => setActiveCue(null), 690);

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
    };
  }, [cue]);

  if (!activeCue) return null;

  const isOpponent = activeCue.actor === 'opponent';
  const handImg = activeCue.action === 'place' ? placeUrl : drawUrl;
  if (!handImg || imgFailed) return null;

  // Compute smooth realistic 3-stage reach-and-retract transform
  let translateY = isOpponent ? -160 : 160;
  let scale = 0.94;
  let opacity = 0;

  if (phase === 'enter') {
    translateY = isOpponent ? -145 : 145;
    scale = 0.96;
    opacity = 0.25;
  } else if (phase === 'reach') {
    translateY = isOpponent ? -22 : 22;
    scale = 1.03;
    opacity = 1;
  } else {
    translateY = isOpponent ? -165 : 165;
    scale = 0.92;
    opacity = 0;
  }

  const showHeldCard =
    (activeCue.action === 'place' && phase !== 'retreat') ||
    (activeCue.action === 'draw' && phase === 'retreat');

  return (
    <div
      className="fixed inset-0 z-[36] pointer-events-none flex items-center justify-center overflow-hidden"
      aria-hidden="true"
    >
      <div
        className="relative flex items-center justify-center transition-all duration-300 ease-out will-change-transform"
        style={{
          transform: `translateY(${translateY}px) scale(${scale}) ${
            isOpponent ? 'rotate(180deg)' : ''
          }`,
          opacity,
        }}
      >
        {/* Carried playing card tucked naturally at the fingertips */}
        {showHeldCard && (activeCue.card || activeCue.faceDown) && (
          <div
            className="absolute -top-6 left-1/2 -translate-x-1/2 z-0 shadow-2xl transition-transform duration-200"
            style={{
              transform: `rotate(${isOpponent ? '180deg' : '-6deg'}) scale(0.82)`,
            }}
          >
            <PlayingCardView
              card={activeCue.card}
              deckId={deckId}
              faceDown={Boolean(activeCue.faceDown || !activeCue.card)}
              size="sm"
            />
          </div>
        )}

        {/* Photorealistic chroma-keyed adult human hand */}
        <img
          src={handImg}
          alt=""
          referrerPolicy="no-referrer"
          draggable={false}
          onError={() => setImgFailed(true)}
          className="relative z-10 w-44 h-44 sm:w-52 sm:h-52 object-contain select-none"
          style={{
            filter: 'drop-shadow(0 18px 20px rgba(0, 0, 0, 0.55))',
          }}
        />
      </div>
    </div>
  );
};
