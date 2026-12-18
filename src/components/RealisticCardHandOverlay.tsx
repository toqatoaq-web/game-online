import React, { useEffect, useRef, useState } from 'react';
import drawHandSrc from '../assets/images/realistic_hand_draw_card_1797557059382.jpg';
import { KoutchinaDeckId, PlayingCard } from '../games/koutchina/types';
import { PlayingCardView } from '../games/koutchina/PlayingCardView';
import { StauntonPiece } from '../games/chess/StauntonPieces';
import { PieceColor, PieceType } from '../games/chess/engine';

export interface CardHandCue {
  id: number;
  action: 'place' | 'draw';
  actor: 'self' | 'opponent';
  game?: 'koutchina' | 'chess' | 'domino';
  card?: PlayingCard;
  faceDown?: boolean;
  chessPiece?: { color: PieceColor; type: PieceType };
  dominoTile?: { a: number; b: number };
  /** Optional board-relative target position (percentage 0..100 of overlay box) */
  targetXPct?: number;
  targetYPct?: number;
}

interface Props {
  cue: CardHandCue | null;
  deckId?: KoutchinaDeckId;
  enabled?: boolean;
}

type FingerId = 'thumb' | 'index' | 'middle' | 'ring' | 'pinky';

interface FingerRigPart {
  id: FingerId;
  mcpX: number;
  mcpY: number;
  pipX: number;
  pipY: number;
  proximalCanvas: HTMLCanvasElement;
  distalCanvas: HTMLCanvasElement;
}

interface ArticulatedHandRig {
  size: number;
  palmCanvas: HTMLCanvasElement;
  fingers: Record<FingerId, FingerRigPart>;
}

const RIG_SIZE = 420;
const ANIM_DURATION_MS = 1260; // Unhurried, realistic human pacing (~1.26s)

let cachedRig: ArticulatedHandRig | null = null;
let inflightRigPromise: Promise<ArticulatedHandRig | null> | null = null;

function createOffscreenCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function findTransparentValley(
  alphaData: Uint8ClampedArray,
  size: number,
  xStart: number,
  xEnd: number,
  yRow: number
): number {
  let bestX = Math.round((xStart + xEnd) / 2);
  let bestRunLen = -1;
  let curRunStart = -1;

  for (let x = xStart; x <= xEnd; x++) {
    const idx = (yRow * size + x) * 4 + 3;
    const isTransparent = alphaData[idx] < 24;
    if (isTransparent) {
      if (curRunStart < 0) curRunStart = x;
    } else if (curRunStart >= 0) {
      const len = x - curRunStart;
      if (len > bestRunLen) {
        bestRunLen = len;
        bestX = Math.round((curRunStart + x) / 2);
      }
      curRunStart = -1;
    }
  }
  if (curRunStart >= 0) {
    const len = xEnd - curRunStart;
    if (len > bestRunLen) {
      bestX = Math.round((curRunStart + xEnd) / 2);
    }
  }
  return bestX;
}

function findFingerMetrics(
  data: Uint8ClampedArray,
  size: number,
  xMin: number,
  xMax: number,
  ySearchTop: number,
  defaultMcpY: number
): { tipY: number; mcpX: number; mcpY: number; pipX: number; pipY: number } {
  let tipY = defaultMcpY - 90;
  for (let y = ySearchTop; y < defaultMcpY; y++) {
    let found = false;
    for (let x = xMin; x <= xMax; x++) {
      if (data[(y * size + x) * 4 + 3] > 70) {
        tipY = y;
        found = true;
        break;
      }
    }
    if (found) break;
  }

  const mcpY = defaultMcpY;
  const pipY = Math.round(tipY + (mcpY - tipY) * 0.54);

  const centerAtY = (yRow: number) => {
    let sum = 0;
    let cnt = 0;
    for (let x = xMin; x <= xMax; x++) {
      if (data[(yRow * size + x) * 4 + 3] > 80) {
        sum += x;
        cnt += 1;
      }
    }
    return cnt > 0 ? Math.round(sum / cnt) : Math.round((xMin + xMax) / 2);
  };

  return {
    tipY,
    mcpX: centerAtY(mcpY),
    mcpY,
    pipX: centerAtY(pipY),
    pipY,
  };
}

function sliceFingerSegment(
  srcData: Uint8ClampedArray,
  size: number,
  xMin: number,
  xMax: number,
  yTop: number,
  yBottom: number,
  featherTop: number,
  featherBottom: number
): HTMLCanvasElement {
  const out = createOffscreenCanvas(size, size);
  const octx = out.getContext('2d');
  if (!octx) return out;

  const imgData = octx.createImageData(size, size);
  const dst = imgData.data;

  const yMinClamped = Math.max(0, Math.floor(yTop - featherTop));
  const yMaxClamped = Math.min(size - 1, Math.ceil(yBottom + featherBottom));
  const xMinClamped = Math.max(0, xMin);
  const xMaxClamped = Math.min(size - 1, xMax);

  for (let y = yMinClamped; y <= yMaxClamped; y++) {
    let vMask = 1;
    if (featherTop > 0 && y < yTop) {
      vMask = Math.max(0, 1 - (yTop - y) / featherTop);
    } else if (featherBottom > 0 && y > yBottom) {
      vMask = Math.max(0, 1 - (y - yBottom) / featherBottom);
    }

    for (let x = xMinClamped; x <= xMaxClamped; x++) {
      const idx = (y * size + x) * 4;
      const srcA = srcData[idx + 3];
      if (srcA === 0) continue;

      let hMask = 1;
      if (x - xMinClamped < 3) hMask = Math.min(hMask, (x - xMinClamped + 1) / 3);
      if (xMaxClamped - x < 3) hMask = Math.min(hMask, (xMaxClamped - x + 1) / 3);

      dst[idx] = srcData[idx];
      dst[idx + 1] = srcData[idx + 1];
      dst[idx + 2] = srcData[idx + 2];
      dst[idx + 3] = Math.round(srcA * vMask * hMask);
    }
  }

  octx.putImageData(imgData, 0, 0);
  return out;
}

function buildArticulatedHandRig(): Promise<ArticulatedHandRig | null> {
  if (cachedRig) return Promise.resolve(cachedRig);
  if (inflightRigPromise) return inflightRigPromise;

  inflightRigPromise = new Promise<ArticulatedHandRig | null>((resolve) => {
    if (typeof document === 'undefined') {
      resolve(null);
      return;
    }

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const size = RIG_SIZE;
        const baseCanvas = createOffscreenCanvas(size, size);
        const ctx = baseCanvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, size, size);
        const frame = ctx.getImageData(0, 0, size, size);
        const data = frame.data;

        // Clean chroma-green key + edge spill removal
        for (let i = 0; i < data.length; i += 4) {
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const maxRB = r > b ? r : b;
          const greenExcess = g - maxRB;

          if (g > 105 && greenExcess > 44) {
            data[i + 3] = 0;
          } else if (g > 70 && greenExcess > 12) {
            const alphaRatio = Math.max(0, Math.min(1, (44 - greenExcess) / 32));
            data[i + 3] = Math.round(255 * alphaRatio);
            if (g > maxRB + 5) {
              data[i + 1] = maxRB + 5;
            }
          }
        }
        ctx.putImageData(frame, 0, 0);

        // Locate exact inter-finger gaps directly from pixel alpha
        const rowUpper = Math.round(size * 0.31);
        const rowThumb = Math.round(size * 0.43);

        const cutThumbIdx = findTransparentValley(
          data,
          size,
          Math.round(size * 0.31),
          Math.round(size * 0.38),
          rowThumb
        );
        const cutIdxMid = findTransparentValley(
          data,
          size,
          Math.round(size * 0.43),
          Math.round(size * 0.49),
          rowUpper
        );
        const cutMidRing = findTransparentValley(
          data,
          size,
          Math.round(size * 0.53),
          Math.round(size * 0.58),
          rowUpper
        );
        const cutRingPinky = findTransparentValley(
          data,
          size,
          Math.round(size * 0.60),
          Math.round(size * 0.66),
          rowUpper
        );

        const bands: Record<FingerId, { xMin: number; xMax: number; mcpY: number; topY: number }> = {
          thumb: {
            xMin: Math.round(size * 0.16),
            xMax: cutThumbIdx,
            mcpY: Math.round(size * 0.60),
            topY: Math.round(size * 0.32),
          },
          index: {
            xMin: cutThumbIdx,
            xMax: cutIdxMid,
            mcpY: Math.round(size * 0.435),
            topY: Math.round(size * 0.10),
          },
          middle: {
            xMin: cutIdxMid,
            xMax: cutMidRing,
            mcpY: Math.round(size * 0.425),
            topY: Math.round(size * 0.08),
          },
          ring: {
            xMin: cutMidRing,
            xMax: cutRingPinky,
            mcpY: Math.round(size * 0.45),
            topY: Math.round(size * 0.13),
          },
          pinky: {
            xMin: cutRingPinky,
            xMax: Math.round(size * 0.78),
            mcpY: Math.round(size * 0.505),
            topY: Math.round(size * 0.23),
          },
        };

        // Build Palm base (everything below knuckle arch with smooth feathered blend)
        const palmCanvas = createOffscreenCanvas(size, size);
        const pctx = palmCanvas.getContext('2d');
        if (pctx) {
          const pImg = pctx.createImageData(size, size);
          const pDst = pImg.data;
          for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
              const idx = (y * size + x) * 4;
              const srcA = data[idx + 3];
              if (srcA === 0) continue;

              let knuckleY = bands.middle.mcpY;
              if (x < cutThumbIdx) {
                knuckleY = bands.thumb.mcpY - 8;
              } else if (x < cutIdxMid) {
                knuckleY = bands.index.mcpY;
              } else if (x < cutMidRing) {
                knuckleY = bands.middle.mcpY;
              } else if (x < cutRingPinky) {
                knuckleY = bands.ring.mcpY;
              } else {
                knuckleY = bands.pinky.mcpY;
              }

              let mask = 0;
              if (y >= knuckleY + 6) {
                mask = 1;
              } else if (y >= knuckleY - 12) {
                mask = (y - (knuckleY - 12)) / 18;
              }
              if (mask > 0) {
                pDst[idx] = data[idx];
                pDst[idx + 1] = data[idx + 1];
                pDst[idx + 2] = data[idx + 2];
                pDst[idx + 3] = Math.round(srcA * mask);
              }
            }
          }
          pctx.putImageData(pImg, 0, 0);
        }

        const fingers = {} as Record<FingerId, FingerRigPart>;
        (Object.keys(bands) as FingerId[]).forEach((fid) => {
          const b = bands[fid];
          const m = findFingerMetrics(data, size, b.xMin, b.xMax, b.topY, b.mcpY);
          const proximalCanvas = sliceFingerSegment(
            data,
            size,
            b.xMin,
            b.xMax,
            m.pipY,
            m.mcpY + 8,
            8,
            10
          );
          const distalCanvas = sliceFingerSegment(
            data,
            size,
            b.xMin,
            b.xMax,
            m.tipY - 2,
            m.pipY + 4,
            2,
            9
          );
          fingers[fid] = {
            id: fid,
            mcpX: m.mcpX,
            mcpY: m.mcpY,
            pipX: m.pipX,
            pipY: m.pipY,
            proximalCanvas,
            distalCanvas,
          };
        });

        cachedRig = { size, palmCanvas, fingers };
        resolve(cachedRig);
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = drawHandSrc;
  });

  return inflightRigPromise;
}

const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);
const easeInCubic = (t: number) => t * t * t;
const easeInOutSine = (t: number) => -(Math.cos(Math.PI * t) - 1) / 2;

const DOMINO_PIPS: Record<number, [number, number][]> = {
  0: [],
  1: [[50, 50]],
  2: [[28, 28], [72, 72]],
  3: [[28, 28], [50, 50], [72, 72]],
  4: [[28, 28], [72, 28], [28, 72], [72, 72]],
  5: [[28, 28], [72, 28], [50, 50], [28, 72], [72, 72]],
  6: [[28, 24], [72, 24], [28, 50], [72, 50], [28, 76], [72, 76]],
};

const MiniDominoHalf: React.FC<{ val: number }> = ({ val }) => {
  const pips = DOMINO_PIPS[val] || [];
  return (
    <div className="relative w-full h-full">
      {pips.map(([x, y], i) => (
        <span
          key={i}
          className="w-1.5 h-1.5 rounded-full bg-slate-900 absolute -translate-x-1/2 -translate-y-1/2"
          style={{ left: `${x}%`, top: `${y}%` }}
        />
      ))}
    </div>
  );
};

export const RealisticCardHandOverlay: React.FC<Props> = ({
  cue,
  deckId = 'sovereignNavy',
  enabled = true,
}) => {
  const [rig, setRig] = useState<ArticulatedHandRig | null>(() => cachedRig);
  const [activeCue, setActiveCue] = useState<CardHandCue | null>(null);
  const [progress, setProgress] = useState<number>(0);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    let alive = true;
    void buildArticulatedHandRig().then((built) => {
      if (alive && built) setRig(built);
    });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!enabled || !cue) {
      if (!enabled) setActiveCue(null);
      return;
    }

    setActiveCue(cue);
    setProgress(0);
    const start = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const elapsed = now - start;
      const p = Math.min(1, elapsed / ANIM_DURATION_MS);
      setProgress(p);
      if (p < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        setActiveCue(null);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [cue, enabled]);

  // Draw 60 FPS articulated multi-finger photorealistic hand
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !rig || !activeCue) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cssSize = 240;
    if (canvas.width !== cssSize * dpr || canvas.height !== cssSize * dpr) {
      canvas.width = cssSize * dpr;
      canvas.height = cssSize * dpr;
    }

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    ctx.save();
    ctx.scale(dpr, dpr);

    // Compute per-finger curl [0 = relaxed open .. 1 = pinched/grasping]
    let grip = 0;
    if (activeCue.action === 'place') {
      if (progress < 0.38) {
        grip = 0.88;
      } else if (progress < 0.68) {
        const releaseT = easeInOutSine((progress - 0.38) / 0.3);
        grip = 0.88 - releaseT * 0.78;
      } else {
        grip = 0.1 + easeInCubic((progress - 0.68) / 0.32) * 0.12;
      }
    } else {
      // 'draw' or pickup
      if (progress < 0.34) {
        grip = 0.14;
      } else if (progress < 0.66) {
        const pinchT = easeInOutSine((progress - 0.34) / 0.32);
        grip = 0.14 + pinchT * 0.78;
      } else {
        grip = 0.92;
      }
    }

    // Anatomical finger cascade (each finger has subtle natural timing & flexion angle)
    const fingerPose: Record<
      FingerId,
      { mcpAngle: number; mcpFlexY: number; pipAngle: number; pipFlexY: number; shade: number }
    > = {
      thumb: {
        mcpAngle: 0.44 * grip - 0.08 * (1 - grip),
        mcpFlexY: 1 - 0.14 * grip,
        pipAngle: 0.28 * grip,
        pipFlexY: 1 - 0.18 * grip,
        shade: grip * 0.12,
      },
      index: {
        mcpAngle: 0.06 * grip - 0.07 * (1 - grip),
        mcpFlexY: 1 - 0.22 * grip,
        pipAngle: 0.12 * grip,
        pipFlexY: 1 - 0.30 * grip,
        shade: grip * 0.16,
      },
      middle: {
        mcpAngle: -0.05 * grip - 0.02 * (1 - grip),
        mcpFlexY: 1 - 0.24 * grip,
        pipAngle: -0.08 * grip,
        pipFlexY: 1 - 0.32 * grip,
        shade: grip * 0.16,
      },
      ring: {
        mcpAngle: -0.14 * grip + 0.04 * (1 - grip),
        mcpFlexY: 1 - 0.30 * grip,
        pipAngle: -0.16 * grip,
        pipFlexY: 1 - 0.36 * grip,
        shade: grip * 0.22,
      },
      pinky: {
        mcpAngle: -0.22 * grip + 0.09 * (1 - grip),
        mcpFlexY: 1 - 0.34 * grip,
        pipAngle: -0.20 * grip,
        pipFlexY: 1 - 0.38 * grip,
        shade: grip * 0.26,
      },
    };

    const drawScale = cssSize / rig.size;
    ctx.scale(drawScale, drawScale);

    // Realistic table shadow beneath hand (tightens when hand lowers near table)
    const closeness =
      progress < 0.36
        ? easeOutCubic(progress / 0.36)
        : progress < 0.68
        ? 1
        : 1 - easeInCubic((progress - 0.68) / 0.32);

    ctx.save();
    ctx.filter = `blur(${Math.round(14 - closeness * 6)}px)`;
    ctx.fillStyle = `rgba(0, 0, 0, ${0.22 + closeness * 0.22})`;
    ctx.beginPath();
    ctx.ellipse(
      rig.size * 0.51 + (1 - closeness) * 14,
      rig.size * 0.53 + (1 - closeness) * 20,
      rig.size * (0.26 - closeness * 0.03),
      rig.size * (0.31 - closeness * 0.03),
      0,
      0,
      Math.PI * 2
    );
    ctx.fill();
    ctx.restore();

    // 1. Palm & wrist base
    ctx.drawImage(rig.palmCanvas, 0, 0);

    // 2. Articulated 2-joint fingers (Proximal phalanx -> Distal phalanx)
    const order: FingerId[] = ['pinky', 'ring', 'thumb', 'middle', 'index'];
    for (const fid of order) {
      const f = rig.fingers[fid];
      const pose = fingerPose[fid];

      ctx.save();
      ctx.translate(f.mcpX, f.mcpY);
      ctx.rotate(pose.mcpAngle);
      ctx.scale(1, pose.mcpFlexY);
      ctx.translate(-f.mcpX, -f.mcpY);

      ctx.drawImage(f.proximalCanvas, 0, 0);

      // Distal phalanx bends independently at PIP middle knuckle
      ctx.save();
      ctx.translate(f.pipX, f.pipY);
      ctx.rotate(pose.pipAngle);
      ctx.scale(1, pose.pipFlexY);
      ctx.translate(-f.pipX, -f.pipY);

      if (pose.shade > 0.01) {
        ctx.filter = `brightness(${(1 - pose.shade).toFixed(2)})`;
      }
      ctx.drawImage(f.distalCanvas, 0, 0);
      ctx.restore();

      ctx.restore();
    }

    ctx.restore();
  }, [rig, activeCue, progress]);

  if (!enabled || !activeCue || !rig) return null;

  const isOpponent = activeCue.actor === 'opponent';

  // Smooth unhurried hand flight path (0 -> 0.36 approach, 0.36 -> 0.68 interact, 0.68 -> 1 retreat)
  let travel = 0; // 0 = off-table, 1 = on-table target
  let handScale = 1.04;
  let handOpacity = 1;
  let tiltDeg = isOpponent ? -6 : 6;

  if (progress < 0.36) {
    const t = easeOutCubic(progress / 0.36);
    travel = t;
    handScale = 1.08 - t * 0.12;
    handOpacity = Math.min(1, progress / 0.12);
    tiltDeg = (1 - t) * (isOpponent ? -10 : 10);
  } else if (progress < 0.68) {
    travel = 1;
    const micro = Math.sin(((progress - 0.36) / 0.32) * Math.PI);
    handScale = 0.96 - micro * 0.02;
    handOpacity = 1;
    tiltDeg = micro * (isOpponent ? 2 : -2);
  } else {
    const t = easeInCubic((progress - 0.68) / 0.32);
    travel = 1 - t;
    handScale = 0.96 + t * 0.1;
    handOpacity = Math.max(0, 1 - (progress - 0.78) / 0.22);
    tiltDeg = t * (isOpponent ? 9 : -9);
  }

  const translateY = (1 - travel) * (isOpponent ? -190 : 190);

  const showObject =
    (activeCue.action === 'place' && progress < 0.54) ||
    (activeCue.action === 'draw' && progress >= 0.52);

  const targetXPct = activeCue.targetXPct ?? 50;
  const targetYPct = activeCue.targetYPct ?? 50;

  return (
    <div
      className="absolute inset-0 z-[36] pointer-events-none overflow-hidden"
      aria-hidden="true"
    >
      <div
        className="absolute -translate-x-1/2 -translate-y-1/2 will-change-transform flex items-center justify-center"
        style={{
          left: `${targetXPct}%`,
          top: `${targetYPct}%`,
          opacity: handOpacity,
          transform: `translate(-50%, -50%) translateY(${translateY}px) scale(${handScale}) rotate(${
            (isOpponent ? 180 : 0) + tiltDeg
          }deg)`,
        }}
      >
        {/* Carried object tucked naturally under the pinching index/middle fingertips */}
        {showObject && (
          <div
            className="absolute top-6 left-1/2 -translate-x-1/2 z-0 pointer-events-none"
            style={{
              transform: `rotate(${isOpponent ? '180deg' : '-4deg'}) scale(0.84)`,
            }}
          >
            {(activeCue.game === 'koutchina' || !activeCue.game) &&
              (activeCue.card || activeCue.faceDown) && (
                <div className="shadow-2xl">
                  <PlayingCardView
                    card={activeCue.card}
                    deckId={deckId}
                    faceDown={Boolean(activeCue.faceDown || !activeCue.card)}
                    size="sm"
                  />
                </div>
              )}

            {activeCue.game === 'chess' && activeCue.chessPiece && (
              <div className="w-12 h-12 drop-shadow-[0_8px_10px_rgba(0,0,0,0.65)]">
                <StauntonPiece
                  color={activeCue.chessPiece.color}
                  type={activeCue.chessPiece.type}
                  sizeClass="w-full h-full"
                />
              </div>
            )}

            {activeCue.game === 'domino' && (
              <div
                className="w-11 h-20 rounded-lg border border-amber-800/60 shadow-2xl flex flex-col items-center justify-between p-1"
                style={{
                  background: activeCue.faceDown
                    ? 'linear-gradient(155deg, #2b241d 0%, #15110d 100%)'
                    : 'linear-gradient(155deg, #FFFDF9 0%, #EFE5D3 65%, #DFD0B4 100%)',
                }}
              >
                {activeCue.faceDown || !activeCue.dominoTile ? (
                  <div className="w-full h-full rounded border border-amber-400/40 flex items-center justify-center">
                    <span className="w-2.5 h-2.5 rounded-full bg-amber-400/75" />
                  </div>
                ) : (
                  <>
                    <div className="w-full h-1/2">
                      <MiniDominoHalf val={activeCue.dominoTile.a} />
                    </div>
                    <div className="w-4/5 h-px bg-slate-500/75" />
                    <div className="w-full h-1/2">
                      <MiniDominoHalf val={activeCue.dominoTile.b} />
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        )}

        {/* 60 FPS Multi-Joint Articulated Photorealistic Human Hand */}
        <canvas
          ref={canvasRef}
          className="relative z-10 w-[210px] h-[210px] sm:w-[240px] sm:h-[240px] select-none"
        />
      </div>
    </div>
  );
};
