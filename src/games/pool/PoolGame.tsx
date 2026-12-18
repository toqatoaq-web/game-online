import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Lock,
  Maximize2,
  Minimize2,
  Palette,
  RotateCcw,
  Sparkles,
  Trophy,
} from 'lucide-react';
import { GameLaunchConfig, RoomData } from '../../types/game';
import { GameShell, useGameShellLandscape } from '../../components/GameShell';
import { TableCustomizerPopover } from '../../components/TableCustomizerPopover';
import { useElementSize } from '../../hooks/useElementSize';
import {
  TableFeltSpec,
  useCosmeticsPreferences,
} from '../../services/cosmeticsService';
import { soundEngine } from '../../utils/soundEngine';
import { generateMatchId, getOrCreatePlayerId, subscribeToRoom, updateRoomState } from '../../services/roomService';
import { normalizePoolState } from '../../services/gameStateNormalizer';
import { reportTournamentMatchWinner } from '../../services/tournamentService';
import {
  awardMatchXp,
  getItemPrice,
  isProfileItemUnlocked,
  loadPlayerProfile,
  PlayerProfile,
  purchaseCosmeticItem,
  subscribePlayerProfile,
  syncProfileUnlocks,
} from '../../services/playerProfileService';
import {
  CUE_ARMORY,
  CUE_SPRITE_METRICS,
  getCuePreviewDataUrl,
  getCueSprite,
  isCueUnlocked,
  loadEquippedCueId,
  loadPoolCareerStats,
  saveEquippedCueId,
  savePoolCareerStats,
} from './cueArmory';
import {
  ActiveSpinState,
  BALL_COLORS,
  BALL_R,
  computeAimPreview,
  createInitialRack,
  isValidCuePlacement,
  POCKETS,
  stepPhysics,
  TABLE_H,
  TABLE_W,
} from './physics';
import { computeAIShot, evaluateShot, getBallGroup } from './rules';
import {
  CueStickSpec,
  PocketDropAnim,
  PoolBall,
  PoolCareerStats,
  PoolMatchState,
  ShotRecord,
  SpinOffset,
} from './types';

let cachedBaizePattern: CanvasPattern | null = null;
function getBaizePattern(ctx: CanvasRenderingContext2D): CanvasPattern | null {
  if (cachedBaizePattern) return cachedBaizePattern;
  if (typeof document === 'undefined') return null;
  const tile = document.createElement('canvas');
  tile.width = 6;
  tile.height = 6;
  const tctx = tile.getContext('2d');
  if (!tctx) return null;
  tctx.fillStyle = 'rgba(255,255,255,0.032)';
  tctx.fillRect(1, 1, 1, 1);
  tctx.fillStyle = 'rgba(0,0,0,0.07)';
  tctx.fillRect(4, 4, 1, 1);
  cachedBaizePattern = ctx.createPattern(tile, 'repeat');
  return cachedBaizePattern;
}

interface Props {
  config: GameLaunchConfig;
  onExit: () => void;
}

const RAIL_PAD = 28;
const FULL_W = TABLE_W + RAIL_PAD * 2;
const FULL_H = TABLE_H + RAIL_PAD * 2;

interface CameraTransform {
  scale: number;
  offsetX: number;
  offsetY: number;
}

function computeTargetPoolCamera(
  cssW: number,
  cssH: number,
  zoomMode: 'close' | 'full',
  cueBall: PoolBall | undefined,
  isSimulating: boolean,
  ballInHand: boolean
): CameraTransform {
  const padW = Math.max(120, cssW - 10);
  const padH = Math.max(100, cssH - 10);
  const baseScale = Math.min(padW / FULL_W, padH / FULL_H);
  if (
    zoomMode === 'full' ||
    isSimulating ||
    ballInHand ||
    !cueBall ||
    cueBall.pocketed
  ) {
    return {
      scale: baseScale,
      offsetX: (cssW - FULL_W * baseScale) / 2,
      offsetY: (cssH - FULL_H * baseScale) / 2,
    };
  }

  const zoomFactor = cssW < 760 ? 1.28 : 1.22;
  const scale = baseScale * zoomFactor;
  // Blend cue ball position with table center so framing feels close yet keeps nearby pockets in sight
  const focusX = RAIL_PAD + cueBall.x * 0.68 + (TABLE_W / 2) * 0.32;
  const focusY = RAIL_PAD + cueBall.y * 0.68 + (TABLE_H / 2) * 0.32;

  const rawOffX = cssW / 2 - focusX * scale;
  const rawOffY = cssH / 2 - focusY * scale;

  const scaledW = FULL_W * scale;
  const scaledH = FULL_H * scale;

  const offsetX =
    scaledW > cssW
      ? Math.max(cssW - scaledW, Math.min(0, rawOffX))
      : (cssW - scaledW) / 2;
  const offsetY =
    scaledH > cssH
      ? Math.max(cssH - scaledH, Math.min(0, rawOffY))
      : (cssH - scaledH) / 2;

  return { scale, offsetX, offsetY };
}

function createInitialMatchState(names: string[]): PoolMatchState {
  return {
    balls: createInitialRack(),
    currentPlayer: 0,
    playerGroups: [null, null],
    isBreakShot: true,
    ballInHand: false,
    foulReason: null,
    winner: null,
    winReason: null,
    lastMessage: `${names[0] || 'Player 1'} to break`,
    calledPocket: null,
    turnId: 0,
  };
}

function mapClientToLocal(
  el: HTMLElement,
  clientX: number,
  clientY: number,
  isRotated90: boolean
): { x: number; y: number; w: number; h: number } {
  const rect = el.getBoundingClientRect();
  if (!isRotated90) {
    return {
      x: clientX - rect.left,
      y: clientY - rect.top,
      w: rect.width,
      h: rect.height,
    };
  }
  // Rotated +90deg clockwise around center:
  // Physical +Y (top -> bottom) aligns with Local +X (0 -> clientWidth)
  // Physical -X (right -> left) aligns with Local +Y (0 -> clientHeight)
  const localW = el.clientWidth || rect.height;
  const localH = el.clientHeight || rect.width;
  const normX = rect.height > 0 ? (clientY - rect.top) / rect.height : 0;
  const normY = rect.width > 0 ? (rect.right - clientX) / rect.width : 0;
  return {
    x: normX * localW,
    y: normY * localH,
    w: localW,
    h: localH,
  };
}

function drawWoodGrainRails(ctx: CanvasRenderingContext2D) {
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(0, 0, FULL_W, FULL_H, 28);
  ctx.clip();

  const railGrad = ctx.createLinearGradient(0, 0, FULL_W, FULL_H);
  railGrad.addColorStop(0, '#62311A');
  railGrad.addColorStop(0.35, '#472110');
  railGrad.addColorStop(0.7, '#3B1A0C');
  railGrad.addColorStop(1, '#281006');
  ctx.fillStyle = railGrad;
  ctx.fillRect(0, 0, FULL_W, FULL_H);

  ctx.lineWidth = 1.4;
  for (let i = 0; i < 42; i++) {
    const y = (i / 42) * FULL_H;
    ctx.strokeStyle = i % 2 === 0 ? 'rgba(20, 7, 3, 0.24)' : 'rgba(138, 76, 42, 0.16)';
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(
      FULL_W * 0.3,
      y + Math.sin(i * 0.7) * 9,
      FULL_W * 0.7,
      y - Math.cos(i * 0.5) * 9,
      FULL_W,
      y + Math.sin(i) * 4
    );
    ctx.stroke();
  }

  ctx.lineWidth = 1.1;
  for (let j = 0; j < 18; j++) {
    const x = j < 9 ? (j / 9) * RAIL_PAD : FULL_W - ((j - 9) / 9) * RAIL_PAD;
    ctx.strokeStyle = 'rgba(24, 9, 4, 0.2)';
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.quadraticCurveTo(x + Math.sin(j) * 4, FULL_H / 2, x, FULL_H);
    ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(255, 224, 178, 0.14)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(2, 2, FULL_W - 4, FULL_H - 4, 26);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(212, 175, 55, 0.55)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(7, 7, FULL_W - 14, FULL_H - 14, 22);
  ctx.stroke();

  ctx.restore();
}

function drawDiamondSight(ctx: CanvasRenderingContext2D, cx: number, cy: number, horizontal: boolean) {
  const rx = horizontal ? 6 : 3.6;
  const ry = horizontal ? 3.6 : 6;

  ctx.fillStyle = '#1E0D05';
  ctx.beginPath();
  ctx.moveTo(cx, cy - ry - 1.2);
  ctx.lineTo(cx + rx + 1.2, cy);
  ctx.lineTo(cx, cy + ry + 1.2);
  ctx.lineTo(cx - rx - 1.2, cy);
  ctx.closePath();
  ctx.fill();

  const grad = ctx.createLinearGradient(cx - rx, cy - ry, cx + rx, cy + ry);
  grad.addColorStop(0, '#FFF8DC');
  grad.addColorStop(0.5, '#E5C158');
  grad.addColorStop(1, '#B8891E');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(cx, cy - ry);
  ctx.lineTo(cx + rx, cy);
  ctx.lineTo(cx, cy + ry);
  ctx.lineTo(cx - rx, cy);
  ctx.closePath();
  ctx.fill();
}

function drawGlossyPoolBall(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  id: number,
  spinAngle: number,
  rollHeading: number,
  scale = 1,
  alpha = 1,
  spinDot?: SpinOffset
) {
  const r = BALL_R * scale;
  if (r < 1 || alpha <= 0.01) return;

  ctx.save();
  ctx.globalAlpha = alpha;

  ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
  ctx.beginPath();
  ctx.ellipse(x + 3.2 * scale, y + 4.2 * scale, r, r * 0.9, 0, 0, Math.PI * 2);
  ctx.fill();

  const color = BALL_COLORS[id] || '#FFFFFF';

  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.clip();

  if (id === 0) {
    const cueGrad = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r);
    cueGrad.addColorStop(0, '#FFFFFF');
    cueGrad.addColorStop(0.7, '#E8EDF5');
    cueGrad.addColorStop(1, '#94A3B8');
    ctx.fillStyle = cueGrad;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);

    if (spinDot && (Math.abs(spinDot.x) > 0.05 || Math.abs(spinDot.y) > 0.05)) {
      ctx.fillStyle = '#E11D48';
      ctx.beginPath();
      ctx.arc(
        x + spinDot.x * r * 0.45,
        y - spinDot.y * r * 0.45,
        Math.max(1.8, 2.7 * scale),
        0,
        Math.PI * 2
      );
      ctx.fill();
    }
  } else if (id >= 9) {
    ctx.fillStyle = '#F8FAFC';
    ctx.fillRect(x - r, y - r, r * 2, r * 2);

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rollHeading + spinAngle * 0.28);
    const bandShift = Math.sin(spinAngle * 0.85) * r * 0.35;
    ctx.fillStyle = color;
    ctx.fillRect(-r * 1.2, bandShift - r * 0.54, r * 2.4, r * 1.08);
    ctx.restore();
  } else {
    ctx.fillStyle = color;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  if (id !== 0) {
    const wrapped = ((spinAngle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    const frontSin = Math.sin(wrapped);
    const frontCos = Math.cos(wrapped);
    const offsetMag = frontSin * r * 0.48;
    const medX = x + Math.cos(rollHeading) * offsetMag;
    const medY = y + Math.sin(rollHeading) * offsetMag;
    const foreshorten = Math.max(0.32, Math.abs(frontCos));
    const medRadius = 6.2 * scale;

    if (frontCos >= -0.35) {
      ctx.save();
      ctx.translate(medX, medY);
      ctx.rotate(rollHeading);
      ctx.scale(foreshorten, 1);
      ctx.rotate(-rollHeading);

      ctx.fillStyle = '#FFFDF9';
      ctx.beginPath();
      ctx.arc(0, 0, medRadius, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = 'rgba(0, 0, 0, 0.2)';
      ctx.lineWidth = 0.7;
      ctx.stroke();

      ctx.rotate(rollHeading * 0.35 + spinAngle * 0.22);
      ctx.fillStyle = '#0F172A';
      ctx.font = `bold ${Math.max(5, 7.6 * scale)}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(id), 0, 0.4 * scale);
      ctx.restore();
    }
  }

  const shadeGrad = ctx.createRadialGradient(
    x - r * 0.34,
    y - r * 0.34,
    r * 0.12,
    x,
    y,
    r
  );
  shadeGrad.addColorStop(0, 'rgba(255, 255, 255, 0.22)');
  shadeGrad.addColorStop(0.55, 'rgba(0, 0, 0, 0)');
  shadeGrad.addColorStop(0.86, 'rgba(0, 0, 0, 0.32)');
  shadeGrad.addColorStop(1, 'rgba(0, 0, 0, 0.56)');
  ctx.fillStyle = shadeGrad;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.lineWidth = 1.1 * scale;
  ctx.beginPath();
  ctx.arc(x, y, r - 0.6 * scale, 0.25, Math.PI * 0.48);
  ctx.stroke();

  ctx.save();
  ctx.translate(x - r * 0.36, y - r * 0.36);
  ctx.rotate(-Math.PI / 4);
  const specGlow = ctx.createRadialGradient(0, 0, 0.4, 0, 0, r * 0.42);
  specGlow.addColorStop(0, 'rgba(255, 255, 255, 0.92)');
  specGlow.addColorStop(0.45, 'rgba(255, 255, 255, 0.42)');
  specGlow.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = specGlow;
  ctx.beginPath();
  ctx.ellipse(0, 0, r * 0.42, r * 0.24, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
  ctx.beginPath();
  ctx.arc(x - r * 0.42, y - r * 0.42, Math.max(0.9, 1.5 * scale), 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
  ctx.restore();
}

export const PoolGame: React.FC<Props> = ({ config, onExit }) => {
  const [profile, setProfile] = useState<PlayerProfile>(() => loadPlayerProfile());
  const [careerStats, setCareerStats] = useState<PoolCareerStats>(() => loadPoolCareerStats());
  const [selectedCue, setSelectedCue] = useState<CueStickSpec>(() => {
    const stats = loadPoolCareerStats();
    const prof = loadPlayerProfile();
    let savedId: string | null = null;
    try {
      savedId = localStorage.getItem('majlis_pool_equipped_cue_v2');
    } catch {
      savedId = null;
    }
    const savedCue = savedId ? CUE_ARMORY.find((c) => c.id === savedId) : undefined;
    if (
      savedCue &&
      (isCueUnlocked(savedCue, stats) || isProfileItemUnlocked(prof, `cue:${savedCue.id}`))
    ) {
      return savedCue;
    }
    const id = loadEquippedCueId(stats);
    return CUE_ARMORY.find((c) => c.id === id) || CUE_ARMORY[0];
  });
  const [unlockToast, setUnlockToast] = useState<string | null>(null);
  const [armoryToast, setArmoryToast] = useState<string | null>(null);
  const [match, setMatch] = useState<PoolMatchState>(() =>
    createInitialMatchState(config.playerNames)
  );
  const { tableFelt } = useCosmeticsPreferences();
  const [showTableCustomizer, setShowTableCustomizer] = useState(false);
  const [showArmory, setShowArmory] = useState(false);
  const [cameraMode, setCameraMode] = useState<'close' | 'full'>('full');
  const [spinUi, setSpinUi] = useState<SpinOffset>({ x: 0, y: 0 });
  const [showSpinPad, setShowSpinPad] = useState(false);

  useEffect(() => subscribePlayerProfile(setProfile), []);
  const [isShooting, setIsShooting] = useState<boolean>(false);
  const [shotTimeLeft, setShotTimeLeft] = useState<number>(selectedCue.shotTimerSec);

  // Coordinate CSS-rotated landscape fallback from GameShell to prevent double-rotation
  const { isCssRotated: isPortraitFallback } = useGameShellLandscape();

  // DOM element refs for native zero-React-render pointer pipeline
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const powerElRef = useRef<HTMLDivElement | null>(null);
  const powerFillRef = useRef<HTMLDivElement | null>(null);
  const powerPctRef = useRef<HTMLSpanElement | null>(null);
  const { ref: containerRef, width: wrapW, height: wrapH } = useElementSize<HTMLDivElement>();

  // Mutable 60/120 FPS state refs (never trigger React re-renders during drag)
  const simBallsRef = useRef<PoolBall[]>(match.balls.map((b) => ({ ...b })));
  const droppingBallsRef = useRef<PocketDropAnim[]>([]);
  const isSimulatingRef = useRef<boolean>(false);
  const aimAngleRef = useRef<number>(0);
  const targetAimAngleRef = useRef<number>(0);
  const aimLerpFactorRef = useRef<number>(0.85);
  const pullPowerRef = useRef<number>(0);
  const spinRef = useRef<SpinOffset>({ x: 0, y: 0 });
  const cameraModeRef = useRef<'close' | 'full'>(cameraMode);
  const viewTransformRef = useRef<CameraTransform | null>(null);
  const matchRef = useRef<PoolMatchState>(match);
  const careerStatsRef = useRef<PoolCareerStats>(careerStats);
  const selectedCueRef = useRef<CueStickSpec>(selectedCue);
  const tableFeltRef = useRef<TableFeltSpec>(tableFelt);
  const isPortraitFallbackRef = useRef<boolean>(isPortraitFallback);
  const isHumanTurnRef = useRef<boolean>(false);

  const shotRecordRef = useRef<ShotRecord>({
    firstHitBallId: null,
    pocketedBallIds: [],
    railTouchedAfterHit: false,
    cuePocketed: false,
  });
  const activeSpinRef = useRef<ActiveSpinState>({
    follow: 0,
    english: 0,
    appliedAfterFirstHit: false,
  });

  const pointerStateRef = useRef<{
    canvasPointerId: number | null;
    draggingCueBall: boolean;
    draggingAim: boolean;
    lastFingerAngle: number;
    lastClientX: number;
    lastClientY: number;
    powerPointerId: number | null;
    powerStartLocalY: number;
  }>({
    canvasPointerId: null,
    draggingCueBall: false,
    draggingAim: false,
    lastFingerAngle: 0,
    lastClientX: 0,
    lastClientY: 0,
    powerPointerId: null,
    powerStartLocalY: 0,
  });

  const [isRoomSynced, setIsRoomSynced] = useState<boolean>(config.mode !== 'online');
  const isRoomSyncedRef = useRef<boolean>(config.mode !== 'online');
  isRoomSyncedRef.current = isRoomSynced;
  const activeMatchIdRef = useRef<string | null>(config.matchId || null);

  const hasMatchWinner = match.winner === 0 || match.winner === 1;

  const isHumanTurn =
    isRoomSynced &&
    !config.isSpectator &&
    !hasMatchWinner &&
    !isShooting &&
    (config.mode === 'local' ||
      (config.mode === 'ai' && match.currentPlayer === 0) ||
      (config.mode === 'online' && match.currentPlayer === (config.localPlayerIndex ?? 0)));

  matchRef.current = match;
  careerStatsRef.current = careerStats;
  selectedCueRef.current = selectedCue;
  tableFeltRef.current = tableFelt;
  cameraModeRef.current = cameraMode;
  isPortraitFallbackRef.current = isPortraitFallback;
  isHumanTurnRef.current = isHumanTurn;

  // Helper to update Power Meter DOM directly at 120 FPS without React re-renders
  const syncPowerDom = useCallback((p: number) => {
    pullPowerRef.current = p;
    if (powerPctRef.current) {
      powerPctRef.current.textContent = `${Math.round(p * 100)}%`;
    }
    if (powerFillRef.current) {
      powerFillRef.current.style.height = `${Math.max(12, p * 100)}%`;
      powerFillRef.current.style.background =
        p > 0.78
          ? 'linear-gradient(180deg, #F59E0B, #EF4444)'
          : 'linear-gradient(180deg, #34D399, #F59E0B)';
    }
  }, []);

  // Orientation locking and restoration handled cleanly by GameShell landscape engine

  const recordCareerProgress = useCallback(
    (ballsCount: number, didHumanWin: boolean) => {
      if (config.isSpectator) return;
      if (ballsCount <= 0 && !didHumanWin) return;
      const prev = careerStatsRef.current;
      const updated: PoolCareerStats = {
        ballsPocketed: prev.ballsPocketed + ballsCount,
        wins: prev.wins + (didHumanWin ? 1 : 0),
      };
      const newlyUnlocked = CUE_ARMORY.filter(
        (c) => !isCueUnlocked(c, prev) && isCueUnlocked(c, updated)
      );
      savePoolCareerStats(updated);
      setCareerStats(updated);
      syncProfileUnlocks();
      if (newlyUnlocked.length > 0) {
        setUnlockToast(`Unlocked Cue: ${newlyUnlocked[0].name}!`);
      }
    },
    [config.isSpectator]
  );

  const matchXpAwardedRef = useRef(false);
  useEffect(() => {
    if (!isRoomSynced || (match.winner !== 0 && match.winner !== 1)) {
      matchXpAwardedRef.current = false;
      return;
    }
    if (config.isSpectator || matchXpAwardedRef.current) return;
    matchXpAwardedRef.current = true;
    const matchId = activeMatchIdRef.current || config.matchId || 'local';
    console.info('[MatchEnd]', {
      game: 'pool',
      roomCode: config.roomCode || 'offline',
      matchId,
      winner: match.winner,
      endReason: match.winReason || '8ball',
    });
    const won =
      config.mode === 'local' ||
      (config.mode === 'ai' && match.winner === 0) ||
      (config.mode === 'online' && match.winner === (config.localPlayerIndex ?? 0));
    awardMatchXp({
      gameId: 'pool',
      won,
      matchKey: `pool-${config.roomCode || 'local'}-${matchId}-${match.turnId}-${match.winner}`,
    });
    if (won && config.mode === 'online' && config.tournamentCode && config.tournamentMatchId) {
      void reportTournamentMatchWinner({
        tournamentCode: config.tournamentCode,
        matchId: config.tournamentMatchId,
        winnerId: getOrCreatePlayerId(),
      });
    }
  }, [
    isRoomSynced,
    match.winner,
    match.winReason,
    match.turnId,
    config.mode,
    config.roomCode,
    config.matchId,
    config.localPlayerIndex,
    config.isSpectator,
    config.tournamentCode,
    config.tournamentMatchId,
  ]);

  useEffect(() => {
    if (!unlockToast) return;
    const t = setTimeout(() => setUnlockToast(null), 3500);
    return () => clearTimeout(t);
  }, [unlockToast]);

  const handleRestart = useCallback(async () => {
    const nextMatchId =
      config.mode === 'online' ? generateMatchId() : activeMatchIdRef.current || undefined;
    if (nextMatchId) activeMatchIdRef.current = nextMatchId;
    const fresh: PoolMatchState = {
      ...createInitialMatchState(config.playerNames),
      turnId: config.mode === 'online' ? Math.max(1, matchRef.current.turnId + 1) : 0,
      ...(nextMatchId ? { matchId: nextMatchId } : {}),
    };
    simBallsRef.current = fresh.balls.map((b) => ({ ...b }));
    droppingBallsRef.current = [];
    isSimulatingRef.current = false;
    setIsShooting(false);
    aimAngleRef.current = 0;
    targetAimAngleRef.current = 0;
    syncPowerDom(0);
    setMatch(fresh);
    setShotTimeLeft(selectedCueRef.current.shotTimerSec);
    if (config.mode === 'online' && config.roomCode && !config.isSpectator) {
      await updateRoomState(config.roomCode, {
        status: 'playing',
        gameState: fresh,
        ...(nextMatchId ? { matchId: nextMatchId } : {}),
        winner: null,
        endReason: null,
        turnStartedAt: Date.now(),
      });
    }
  }, [config, syncPowerDom]);

  const spectatorHydratedRef = useRef(false);
  useEffect(() => {
    if (config.mode !== 'online' || !config.roomCode) return;
    spectatorHydratedRef.current = false;
    isRoomSyncedRef.current = false;
    setIsRoomSynced(false);
    const unsub = subscribeToRoom<PoolMatchState>(
      config.roomCode,
      (room: RoomData<PoolMatchState> | null) => {
        if (!room) return;
        const targetMatchId = room.matchId || activeMatchIdRef.current || config.matchId || null;
        if (targetMatchId) activeMatchIdRef.current = targetMatchId;

        if (
          !isRoomSyncedRef.current &&
          room.status !== 'playing' &&
          !(config.isSpectator && room.status === 'finished' && room.gameState)
        ) {
          return;
        }

        const incoming = room.gameState
          ? normalizePoolState(room.gameState, config.playerNames)
          : null;
        const incomingMatchId = incoming?.matchId;
        const hasStaleOrMissingState =
          !incoming || (Boolean(targetMatchId) && incomingMatchId !== targetMatchId);

        if (
          hasStaleOrMissingState &&
          room.status === 'playing' &&
          config.isHost &&
          !config.isSpectator
        ) {
          const seeded: PoolMatchState = {
            ...createInitialMatchState(config.playerNames),
            turnId: 1,
            ...(targetMatchId ? { matchId: targetMatchId } : {}),
          };
          simBallsRef.current = seeded.balls.map((b) => ({ ...b }));
          isRoomSyncedRef.current = true;
          setIsRoomSynced(true);
          setMatch(seeded);
          setShotTimeLeft(selectedCueRef.current.shotTimerSec);
          updateRoomState(config.roomCode!, {
            gameState: seeded,
            status: 'playing',
            ...(targetMatchId ? { matchId: targetMatchId } : {}),
            winner: null,
            endReason: null,
            turnStartedAt: Date.now(),
          });
          return;
        }

        if (!incoming) return;
        if (targetMatchId && incomingMatchId !== targetMatchId) return;

        const needsInitialSync = !isRoomSyncedRef.current;
        const needsSpectatorInit = Boolean(config.isSpectator && !spectatorHydratedRef.current);
        if (
          (needsInitialSync || needsSpectatorInit || incoming.turnId > matchRef.current.turnId) &&
          !isSimulatingRef.current
        ) {
          spectatorHydratedRef.current = true;
          isRoomSyncedRef.current = true;
          setIsRoomSynced(true);
          simBallsRef.current = incoming.balls.map((b) => ({ ...b }));
          setMatch(incoming);
          setShotTimeLeft(selectedCueRef.current.shotTimerSec);
        }
      }
    );
    return () => unsub();
  }, [config.mode, config.roomCode, config.isHost, config.isSpectator, config.matchId, config.playerNames]);

  const fireShot = useCallback(
    (angle: number, power: number, appliedSpin: SpinOffset) => {
      if (isSimulatingRef.current || matchRef.current.winner === 0 || matchRef.current.winner === 1) return;
      const cue = simBallsRef.current.find((b) => b.id === 0);
      if (!cue || cue.pocketed) return;

      const activeCue = selectedCueRef.current;
      const clampedPower = Math.max(0.12, Math.min(1, power));
      const speed = clampedPower * 1360 * activeCue.powerMultiplier;

      cue.vx = Math.cos(angle) * speed;
      cue.vy = Math.sin(angle) * speed;
      cue.rollHeading = angle;

      shotRecordRef.current = {
        firstHitBallId: null,
        pocketedBallIds: [],
        railTouchedAfterHit: false,
        cuePocketed: false,
      };
      activeSpinRef.current = {
        follow: appliedSpin.y * activeCue.spinControl,
        english: appliedSpin.x * activeCue.spinControl,
        appliedAfterFirstHit: false,
      };

      isSimulatingRef.current = true;
      setIsShooting(true);
      syncPowerDom(0);
      spinRef.current = { x: 0, y: 0 };
      setSpinUi({ x: 0, y: 0 });
      soundEngine.poolCueStrike(clampedPower);
    },
    [syncPowerDom]
  );
  const fireShotRef = useRef(fireShot);
  fireShotRef.current = fireShot;

  useEffect(() => {
    setShotTimeLeft(selectedCue.shotTimerSec);
  }, [match.turnId, selectedCue.shotTimerSec]);

  useEffect(() => {
    if (!isRoomSynced || hasMatchWinner || isShooting) return;
    const iv = setInterval(() => {
      setShotTimeLeft((prev) => {
        if (prev <= 1) {
          if (isHumanTurnRef.current) {
            const opp: 0 | 1 = matchRef.current.currentPlayer === 0 ? 1 : 0;
            const oppName = config.playerNames[opp] || `Player ${opp + 1}`;
            const matchId = activeMatchIdRef.current || config.matchId || undefined;
            const nextState: PoolMatchState = {
              ...matchRef.current,
              currentPlayer: opp,
              ballInHand: true,
              foulReason: 'Shot clock expired!',
              lastMessage: `Time expired! ${oppName} has Ball-in-Hand.`,
              turnId: matchRef.current.turnId + 1,
              ...(matchId ? { matchId } : {}),
            };
            soundEngine.foulBuzz();
            setMatch(nextState);
            if (config.mode === 'online' && config.roomCode && !config.isSpectator) {
              updateRoomState(config.roomCode, {
                gameState: nextState,
                ...(matchId ? { matchId } : {}),
                turnStartedAt: Date.now(),
              });
            }
          }
          return selectedCueRef.current.shotTimerSec;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(iv);
  }, [isRoomSynced, match.winner, isShooting, config]);

  // Smart AI Turn trigger
  useEffect(() => {
    if (config.mode !== 'ai') return;
    if (hasMatchWinner || match.currentPlayer !== 1 || isShooting) return;

    let innerTimer: number | null = null;
    const timer = window.setTimeout(() => {
      const plan = computeAIShot(matchRef.current, config.difficulty);
      if (plan.placeCue) {
        const cue = simBallsRef.current.find((b) => b.id === 0);
        if (cue) {
          cue.pocketed = false;
          cue.x = plan.placeCue.x;
          cue.y = plan.placeCue.y;
        }
      }
      aimAngleRef.current = plan.angle;
      targetAimAngleRef.current = plan.angle;
      innerTimer = window.setTimeout(() => {
        fireShotRef.current(plan.angle, plan.power, { x: 0, y: 0.15 });
      }, 420);
    }, 650);

    return () => {
      window.clearTimeout(timer);
      if (innerTimer !== null) window.clearTimeout(innerTimer);
    };
  }, [config.mode, config.difficulty, match.currentPlayer, match.winner, match.turnId, isShooting]);

  // Zero-Latency Native { passive: false } Pointer Pipeline for Canvas and Power Meter
  useEffect(() => {
    const canvasEl = canvasRef.current;
    const powerEl = powerElRef.current;
    if (!canvasEl || !powerEl) return;

    const pointerToTable = (clientX: number, clientY: number) => {
      const local = mapClientToLocal(canvasEl, clientX, clientY, isPortraitFallbackRef.current);
      const cam = viewTransformRef.current;
      if (cam && cam.scale > 0) {
        return {
          x: (local.x - cam.offsetX) / cam.scale - RAIL_PAD,
          y: (local.y - cam.offsetY) / cam.scale - RAIL_PAD,
        };
      }
      const scale = Math.min(local.w / FULL_W, local.h / FULL_H);
      const offsetX = (local.w - FULL_W * scale) / 2;
      const offsetY = (local.h - FULL_H * scale) / 2;
      return {
        x: (local.x - offsetX) / scale - RAIL_PAD,
        y: (local.y - offsetY) / scale - RAIL_PAD,
      };
    };

    const getLocalSliderY = (clientX: number, clientY: number) =>
      isPortraitFallbackRef.current ? -clientX : clientY;

    const onCanvasDown = (e: PointerEvent) => {
      if (!isHumanTurnRef.current || isSimulatingRef.current) return;
      e.preventDefault();
      const pt = pointerToTable(e.clientX, e.clientY);
      const cue = simBallsRef.current.find((b) => b.id === 0);
      if (!cue) return;

      canvasEl.setPointerCapture(e.pointerId);
      pointerStateRef.current.canvasPointerId = e.pointerId;
      pointerStateRef.current.lastClientX = e.clientX;
      pointerStateRef.current.lastClientY = e.clientY;

      if (matchRef.current.ballInHand && Math.hypot(pt.x - cue.x, pt.y - cue.y) < BALL_R * 3) {
        pointerStateRef.current.draggingCueBall = true;
        return;
      }

      pointerStateRef.current.draggingAim = true;
      aimLerpFactorRef.current = 0.92;
      const ang = Math.atan2(pt.y - cue.y, pt.x - cue.x);
      pointerStateRef.current.lastFingerAngle = ang;
      targetAimAngleRef.current = ang;
      aimAngleRef.current = ang;
    };

    const onCanvasMove = (e: PointerEvent) => {
      if (pointerStateRef.current.canvasPointerId !== e.pointerId) return;
      if (!isHumanTurnRef.current || isSimulatingRef.current) return;
      e.preventDefault();

      const moveDist = Math.hypot(
        e.clientX - pointerStateRef.current.lastClientX,
        e.clientY - pointerStateRef.current.lastClientY
      );
      if (moveDist < 0.75) return;
      pointerStateRef.current.lastClientX = e.clientX;
      pointerStateRef.current.lastClientY = e.clientY;

      const pt = pointerToTable(e.clientX, e.clientY);
      const cue = simBallsRef.current.find((b) => b.id === 0);
      if (!cue) return;

      if (pointerStateRef.current.draggingCueBall) {
        const clampedX = Math.max(BALL_R + 14, Math.min(TABLE_W - BALL_R - 14, pt.x));
        const clampedY = Math.max(BALL_R + 14, Math.min(TABLE_H - BALL_R - 14, pt.y));
        if (isValidCuePlacement(simBallsRef.current, clampedX, clampedY)) {
          cue.x = clampedX;
          cue.y = clampedY;
        }
        return;
      }

      if (pointerStateRef.current.draggingAim) {
        aimLerpFactorRef.current = 0.92;
        const curAng = Math.atan2(pt.y - cue.y, pt.x - cue.x);
        const rawDelta = Math.atan2(
          Math.sin(curAng - pointerStateRef.current.lastFingerAngle),
          Math.cos(curAng - pointerStateRef.current.lastFingerAngle)
        );
        pointerStateRef.current.lastFingerAngle = curAng;
        // Precision fine-aim attenuation for slow micro-adjustments around pockets
        const precisionScale = Math.abs(rawDelta) < 0.032 ? 0.62 : 1;
        targetAimAngleRef.current += rawDelta * precisionScale;
      }
    };

    const onCanvasUp = (e: PointerEvent) => {
      if (pointerStateRef.current.canvasPointerId !== e.pointerId) return;
      pointerStateRef.current.canvasPointerId = null;
      pointerStateRef.current.draggingCueBall = false;
      pointerStateRef.current.draggingAim = false;
      if (canvasEl.hasPointerCapture(e.pointerId)) {
        canvasEl.releasePointerCapture(e.pointerId);
      }
    };

    // Left-Edge Pull-Back Power Meter
    const onPowerDown = (e: PointerEvent) => {
      if (!isHumanTurnRef.current || isSimulatingRef.current) return;
      e.preventDefault();
      powerEl.setPointerCapture(e.pointerId);
      pointerStateRef.current.powerPointerId = e.pointerId;
      pointerStateRef.current.powerStartLocalY = getLocalSliderY(e.clientX, e.clientY);
      syncPowerDom(0.08);
    };

    const onPowerMove = (e: PointerEvent) => {
      if (pointerStateRef.current.powerPointerId !== e.pointerId) return;
      if (!isHumanTurnRef.current || isSimulatingRef.current) return;
      e.preventDefault();
      const curY = getLocalSliderY(e.clientX, e.clientY);
      const dy = Math.max(0, curY - pointerStateRef.current.powerStartLocalY);
      const p = Math.min(1, dy / 140);
      syncPowerDom(p);
    };

    const onPowerUp = (e: PointerEvent) => {
      if (pointerStateRef.current.powerPointerId !== e.pointerId) return;
      pointerStateRef.current.powerPointerId = null;
      if (powerEl.hasPointerCapture(e.pointerId)) {
        powerEl.releasePointerCapture(e.pointerId);
      }
      const p = pullPowerRef.current;
      if (p >= 0.14 && isHumanTurnRef.current) {
        fireShotRef.current(aimAngleRef.current, p, spinRef.current);
      } else {
        syncPowerDom(0);
      }
    };

    const opts: AddEventListenerOptions = { passive: false };
    canvasEl.addEventListener('pointerdown', onCanvasDown, opts);
    canvasEl.addEventListener('pointermove', onCanvasMove, opts);
    canvasEl.addEventListener('pointerup', onCanvasUp, opts);
    canvasEl.addEventListener('pointercancel', onCanvasUp, opts);

    powerEl.addEventListener('pointerdown', onPowerDown, opts);
    powerEl.addEventListener('pointermove', onPowerMove, opts);
    powerEl.addEventListener('pointerup', onPowerUp, opts);
    powerEl.addEventListener('pointercancel', onPowerUp, opts);

    return () => {
      canvasEl.removeEventListener('pointerdown', onCanvasDown);
      canvasEl.removeEventListener('pointermove', onCanvasMove);
      canvasEl.removeEventListener('pointerup', onCanvasUp);
      canvasEl.removeEventListener('pointercancel', onCanvasUp);

      powerEl.removeEventListener('pointerdown', onPowerDown);
      powerEl.removeEventListener('pointermove', onPowerMove);
      powerEl.removeEventListener('pointerup', onPowerUp);
      powerEl.removeEventListener('pointercancel', onPowerUp);
    };
  }, [syncPowerDom]);

  // Main 60/120 FPS Physics + High-DPI Cached Sprite Canvas Render Loop
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();

    const renderFrame = (now: number) => {
      const dt = Math.min(0.032, (now - lastTime) / 1000);
      lastTime = now;

      // Smooth shortest-arc cue angle interpolation
      const curAngle = aimAngleRef.current;
      const targetAngle = targetAimAngleRef.current;
      const diff = Math.atan2(Math.sin(targetAngle - curAngle), Math.cos(targetAngle - curAngle));
      if (Math.abs(diff) > 0.00015) {
        aimAngleRef.current = curAngle + diff * aimLerpFactorRef.current;
      } else {
        aimAngleRef.current = targetAngle;
      }

      if (droppingBallsRef.current.length > 0) {
        droppingBallsRef.current = droppingBallsRef.current
          .map((d) => ({ ...d, progress: d.progress + dt * 3.1 }))
          .filter((d) => d.progress < 1);
      }

      if (isSimulatingRef.current) {
        const stillMoving = stepPhysics(
          simBallsRef.current,
          dt,
          shotRecordRef.current,
          activeSpinRef.current,
          {
            onBallCollision: (speed) => soundEngine.poolBallHit(Math.min(1, speed / 750)),
            onPocket: (ball, pocket) => {
              soundEngine.poolPocket();
              droppingBallsRef.current.push({
                ballId: ball.id,
                startX: ball.x,
                startY: ball.y,
                pocketX: pocket.x,
                pocketY: pocket.y,
                spinAngle: ball.spinAngle,
                rollHeading: ball.rollHeading,
                progress: 0,
              });
            },
            onRailHit: (speed) => soundEngine.poolBallHit(Math.min(0.5, speed / 1000)),
          }
        );

        if (!stillMoving && droppingBallsRef.current.length === 0) {
          isSimulatingRef.current = false;
          setIsShooting(false);
          const prevPlayer = matchRef.current.currentPlayer;
          const nextState = evaluateShot(
            matchRef.current,
            simBallsRef.current,
            shotRecordRef.current,
            config.playerNames
          );
          const matchId = activeMatchIdRef.current || config.matchId || undefined;
          const syncedNextState: PoolMatchState = matchId
            ? { ...nextState, matchId }
            : nextState;
          simBallsRef.current = syncedNextState.balls.map((b) => ({ ...b }));
          setMatch(syncedNextState);

          const humanActor =
            config.mode === 'local' ||
            (config.mode === 'ai' && prevPlayer === 0) ||
            (config.mode === 'online' && prevPlayer === (config.localPlayerIndex ?? 0));
          const syncedHasWinner =
            syncedNextState.winner === 0 || syncedNextState.winner === 1;
          const humanWon =
            syncedHasWinner &&
            (config.mode === 'local' ||
              (config.mode === 'ai' && syncedNextState.winner === 0) ||
              (config.mode === 'online' && syncedNextState.winner === (config.localPlayerIndex ?? 0)));
          recordCareerProgress(
            humanActor ? shotRecordRef.current.pocketedBallIds.length : 0,
            humanWon
          );

          if (syncedNextState.foulReason) soundEngine.foulBuzz();
          if (syncedHasWinner) soundEngine.winFanfare();
          if (config.mode === 'online' && config.roomCode && !config.isSpectator) {
            updateRoomState(config.roomCode, {
              gameState: syncedNextState,
              status: syncedHasWinner ? 'finished' : 'playing',
              ...(matchId ? { matchId } : {}),
              ...(syncedHasWinner
                ? {
                    winner: syncedNextState.winner,
                    endReason: syncedNextState.winReason || '8ball',
                  }
                : {}),
              turnStartedAt: Date.now(),
            });
          }
        }
      }

      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const dpr = window.devicePixelRatio || 1;
          const cssW = canvas.clientWidth;
          const cssH = canvas.clientHeight;
          if (cssW > 0 && cssH > 0) {
            if (
              canvas.width !== Math.floor(cssW * dpr) ||
              canvas.height !== Math.floor(cssH * dpr)
            ) {
              canvas.width = Math.floor(cssW * dpr);
              canvas.height = Math.floor(cssH * dpr);
            }

            // Clear entire canvas backing store every frame so rotating/pulling cue sticks never leave trails
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.clearRect(0, 0, canvas.width, canvas.height);

            const cueBall = simBallsRef.current.find((b) => b.id === 0);
            const targetCam = computeTargetPoolCamera(
              cssW,
              cssH,
              cameraModeRef.current,
              cueBall,
              isSimulatingRef.current,
              matchRef.current.ballInHand
            );
            const prevCam = viewTransformRef.current;
            const camAlpha = Math.min(1, 1 - Math.exp(-dt * 9));
            const activeCam: CameraTransform = prevCam
              ? {
                  scale: prevCam.scale + (targetCam.scale - prevCam.scale) * camAlpha,
                  offsetX: prevCam.offsetX + (targetCam.offsetX - prevCam.offsetX) * camAlpha,
                  offsetY: prevCam.offsetY + (targetCam.offsetY - prevCam.offsetY) * camAlpha,
                }
              : targetCam;
            viewTransformRef.current = activeCam;

            ctx.save();
            ctx.scale(dpr, dpr);
            ctx.translate(activeCam.offsetX, activeCam.offsetY);
            ctx.scale(activeCam.scale, activeCam.scale);

            drawWoodGrainRails(ctx);

            ctx.save();
            ctx.translate(RAIL_PAD, RAIL_PAD);

            const activeFelt = tableFeltRef.current;
            const feltGrad = ctx.createRadialGradient(
              TABLE_W / 2,
              TABLE_H / 2,
              40,
              TABLE_W / 2,
              TABLE_H / 2,
              TABLE_W * 0.62
            );
            feltGrad.addColorStop(0, activeFelt.centerHex);
            feltGrad.addColorStop(0.68, activeFelt.midHex);
            feltGrad.addColorStop(1, activeFelt.edgeHex);
            ctx.fillStyle = feltGrad;
            ctx.beginPath();
            ctx.roundRect(0, 0, TABLE_W, TABLE_H, 10);
            ctx.fill();

            const baizePattern = getBaizePattern(ctx);
            if (baizePattern) {
              ctx.fillStyle = baizePattern;
              ctx.beginPath();
              ctx.roundRect(0, 0, TABLE_W, TABLE_H, 10);
              ctx.fill();
            }

            ctx.strokeStyle = 'rgba(0, 0, 0, 0.5)';
            ctx.lineWidth = 10;
            ctx.strokeRect(0, 0, TABLE_W, TABLE_H);

            ctx.strokeStyle = activeFelt.innerBorderHex;
            ctx.lineWidth = activeFelt.id === 'obsidian' ? 2.6 : 2.2;
            ctx.strokeRect(3, 3, TABLE_W - 6, TABLE_H - 6);

            ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(260, 12);
            ctx.lineTo(260, TABLE_H - 12);
            ctx.stroke();

            ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
            ctx.beginPath();
            ctx.arc(730, TABLE_H / 2, 4.2, 0, Math.PI * 2);
            ctx.fill();

            const topSights = [125, 250, 375, 625, 750, 875];
            topSights.forEach((sx) => {
              drawDiamondSight(ctx, sx, -RAIL_PAD / 2, true);
              drawDiamondSight(ctx, sx, TABLE_H + RAIL_PAD / 2, true);
            });
            [125, 250, 375].forEach((sy) => {
              drawDiamondSight(ctx, -RAIL_PAD / 2, sy, false);
              drawDiamondSight(ctx, TABLE_W + RAIL_PAD / 2, sy, false);
            });

            for (const p of POCKETS) {
              ctx.fillStyle = '#2B1409';
              ctx.beginPath();
              ctx.arc(p.x, p.y, p.r + 7, 0, Math.PI * 2);
              ctx.fill();

              ctx.strokeStyle = 'rgba(212, 175, 55, 0.45)';
              ctx.lineWidth = 1.6;
              ctx.beginPath();
              ctx.arc(p.x, p.y, p.r + 6.5, 0, Math.PI * 2);
              ctx.stroke();

              const pGrad = ctx.createRadialGradient(p.x, p.y, 2, p.x, p.y, p.r);
              pGrad.addColorStop(0, '#010205');
              pGrad.addColorStop(0.7, '#060911');
              pGrad.addColorStop(1, '#1A202C');
              ctx.fillStyle = pGrad;
              ctx.beginPath();
              ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
              ctx.fill();
            }

            for (const d of droppingBallsRef.current) {
              const t = Math.min(1, d.progress);
              const easeIn = t * t;
              const swirl = t * 1.4;
              const curX = d.startX + (d.pocketX - d.startX) * easeIn + Math.sin(swirl * 3) * (1 - t) * 3;
              const curY = d.startY + (d.pocketY - d.startY) * easeIn + Math.cos(swirl * 3) * (1 - t) * 3;
              const dropScale = 1 - easeIn * 0.64;
              const dropAlpha = 1 - Math.pow(t, 2.2);
              drawGlossyPoolBall(
                ctx,
                curX,
                curY,
                d.ballId,
                d.spinAngle + t * 5.2,
                d.rollHeading,
                dropScale,
                dropAlpha
              );
            }

            const activeCue = selectedCueRef.current;

            if (
              cueBall &&
              !cueBall.pocketed &&
              !isSimulatingRef.current &&
              matchRef.current.winner !== 0 &&
              matchRef.current.winner !== 1
            ) {
              if (matchRef.current.ballInHand && isHumanTurnRef.current) {
                const valid = isValidCuePlacement(simBallsRef.current, cueBall.x, cueBall.y);
                ctx.strokeStyle = valid
                  ? 'rgba(52, 211, 153, 0.85)'
                  : 'rgba(244, 63, 94, 0.85)';
                ctx.lineWidth = 2.5;
                ctx.setLineDash([5, 4]);
                ctx.beginPath();
                ctx.arc(cueBall.x, cueBall.y, BALL_R + 7, 0, Math.PI * 2);
                ctx.stroke();
                ctx.setLineDash([]);
              }

              const preview = computeAimPreview(
                simBallsRef.current,
                aimAngleRef.current,
                activeCue.aimLength,
                spinRef.current
              );
              if (preview) {
                ctx.strokeStyle = 'rgba(255, 255, 255, 0.82)';
                ctx.lineWidth = 1.9;
                ctx.setLineDash([7, 5]);
                ctx.beginPath();
                ctx.moveTo(cueBall.x, cueBall.y);
                ctx.lineTo(preview.cueEndX, preview.cueEndY);
                ctx.stroke();
                ctx.setLineDash([]);

                if (
                  preview.railBounceEndX !== undefined &&
                  preview.railBounceEndY !== undefined
                ) {
                  ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
                  ctx.lineWidth = 1.4;
                  ctx.setLineDash([4, 5]);
                  ctx.beginPath();
                  ctx.moveTo(preview.cueEndX, preview.cueEndY);
                  ctx.lineTo(preview.railBounceEndX, preview.railBounceEndY);
                  ctx.stroke();
                  ctx.setLineDash([]);
                }

                if (preview.targetBallId !== null) {
                  const targetObj = simBallsRef.current.find((b) => b.id === preview.targetBallId);
                  const activePlayerGroup =
                    matchRef.current.playerGroups?.[matchRef.current.currentPlayer] ?? null;
                  const legalHit =
                    targetObj != null &&
                    (activePlayerGroup === null ||
                      getBallGroup(targetObj.id) === activePlayerGroup ||
                      targetObj.id === 8);
                  const isPocketLocked = preview.pocketLockedId !== null && legalHit;

                  ctx.strokeStyle = isPocketLocked
                    ? 'rgba(52, 211, 153, 0.92)'
                    : 'rgba(255, 255, 255, 0.68)';
                  ctx.lineWidth = isPocketLocked ? 2 : 1.6;
                  ctx.beginPath();
                  ctx.arc(preview.ghostX, preview.ghostY, BALL_R, 0, Math.PI * 2);
                  ctx.stroke();

                  if (targetObj) {
                    ctx.strokeStyle = !legalHit
                      ? 'rgba(244, 63, 94, 0.92)'
                      : isPocketLocked
                      ? 'rgba(52, 211, 153, 0.96)'
                      : 'rgba(251, 191, 36, 0.9)';
                    ctx.lineWidth = isPocketLocked ? 2.8 : 2.3;
                    ctx.beginPath();
                    ctx.moveTo(targetObj.x, targetObj.y);
                    ctx.lineTo(preview.objectEndX, preview.objectEndY);
                    ctx.stroke();

                    if (isPocketLocked && preview.pocketLockedId !== null) {
                      const lockedPocket = POCKETS[preview.pocketLockedId];
                      if (lockedPocket) {
                        ctx.strokeStyle = 'rgba(52, 211, 153, 0.85)';
                        ctx.lineWidth = 2.4;
                        ctx.beginPath();
                        ctx.arc(lockedPocket.x, lockedPocket.y, lockedPocket.r + 3, 0, Math.PI * 2);
                        ctx.stroke();
                      }
                    }
                  }

                  ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
                  ctx.lineWidth = 1.4;
                  ctx.beginPath();
                  ctx.moveTo(preview.ghostX, preview.ghostY);
                  ctx.lineTo(preview.cueDeflectX, preview.cueDeflectY);
                  ctx.stroke();
                }
              }
            }

            for (const b of simBallsRef.current) {
              if (b.pocketed) continue;
              drawGlossyPoolBall(
                ctx,
                b.x,
                b.y,
                b.id,
                b.spinAngle,
                b.rollHeading,
                1,
                1,
                b.id === 0 ? spinRef.current : undefined
              );
            }

            // Draw Cached High-DPI Offscreen Cue Stick Sprite via translate() + rotate()
            if (
              cueBall &&
              !cueBall.pocketed &&
              !isSimulatingRef.current &&
              matchRef.current.winner !== 0 &&
              matchRef.current.winner !== 1
            ) {
              const pullBack = pullPowerRef.current * 82;
              const startDist = BALL_R + 12 + pullBack;
              const sprite = getCueSprite(activeCue, dpr);

              // Subtle felt drop shadow directly beneath the cue stick
              ctx.save();
              ctx.translate(cueBall.x + 2.5, cueBall.y + 4.5);
              ctx.rotate(aimAngleRef.current + Math.PI);
              ctx.fillStyle = 'rgba(0, 0, 0, 0.32)';
              ctx.beginPath();
              ctx.moveTo(startDist, -1.8);
              ctx.lineTo(startDist + CUE_SPRITE_METRICS.cueLength, -5.5);
              ctx.lineTo(startDist + CUE_SPRITE_METRICS.cueLength, 5.5);
              ctx.lineTo(startDist, 1.8);
              ctx.closePath();
              ctx.fill();
              ctx.restore();

              // Crisp pre-rendered high-DPI cue stick sprite
              ctx.save();
              ctx.translate(cueBall.x, cueBall.y);
              ctx.rotate(aimAngleRef.current + Math.PI);
              ctx.drawImage(
                sprite,
                startDist - CUE_SPRITE_METRICS.tipX,
                -CUE_SPRITE_METRICS.centerY,
                CUE_SPRITE_METRICS.logicalWidth,
                CUE_SPRITE_METRICS.logicalHeight
              );
              ctx.restore();
            }

            ctx.restore();
            ctx.restore();
          }
        }
      }

      rafId = requestAnimationFrame(renderFrame);
    };

    rafId = requestAnimationFrame(renderFrame);
    return () => cancelAnimationFrame(rafId);
  }, [config.playerNames, config.mode, config.roomCode, config.localPlayerIndex, config.isSpectator, config.matchId, recordCareerProgress]);

  const safeBalls = Array.isArray(match.balls) ? match.balls : [];
  const solidsLeft = safeBalls.filter((b) => !b.pocketed && b.id >= 1 && b.id <= 7);
  const stripesLeft = safeBalls.filter((b) => !b.pocketed && b.id >= 9 && b.id <= 15);
  const renderPlayerBalls = (idx: 0 | 1) => {
    const grp = Array.isArray(match.playerGroups) ? match.playerGroups[idx] : null;
    if (!grp) return <span className="text-[11px] text-slate-400">Open Table</span>;
    const list = grp === 'solids' ? solidsLeft : stripesLeft;
    if (list.length === 0) {
      return <span className="text-[11px] font-semibold text-amber-300">On 8-Ball</span>;
    }
    return (
      <div className="flex items-center gap-0.5 sm:gap-1 overflow-hidden">
        {list.map((b) => (
          <span
            key={b.id}
            className="w-3.5 h-3.5 sm:w-4 sm:h-4 rounded-full text-[8px] sm:text-[9px] font-bold flex items-center justify-center border border-white/30 text-white shadow-sm shrink-0"
            style={{ backgroundColor: BALL_COLORS[b.id] }}
          >
            {b.id}
          </span>
        ))}
      </div>
    );
  };

  const arenaContent = (
    <div className="flex-1 min-h-0 flex flex-col p-0 sm:p-0.5 gap-0.5 overflow-hidden relative">

      {/* Unlock Toast */}
      {unlockToast && (
        <div className="absolute top-12 left-1/2 -translate-x-1/2 z-40 glass-panel rounded-xl px-4 py-2 text-xs font-bold text-amber-200 shadow-xl pointer-events-none whitespace-nowrap">
          {unlockToast}
        </div>
      )}

      {/* Ultra-Compact Player & Turn HUD to maximize table viewport */}
      <div className="shrink-0 grid grid-cols-3 items-center gap-1.5 px-2 sm:px-3 py-0.5 rounded-xl glass-card">
        <div className={`min-w-0 flex items-center gap-1.5 ${match.currentPlayer === 0 ? 'opacity-100' : 'opacity-65'}`}>
          <span className="text-[11px] sm:text-xs font-bold text-slate-100 truncate">
            {config.playerNames[0] || 'Player 1'}
          </span>
          {match.currentPlayer === 0 && !hasMatchWinner && (
            <span className="text-[9px] font-bold text-emerald-300 shrink-0">●</span>
          )}
          <div className="min-w-0 overflow-hidden hidden xs:block sm:block">{renderPlayerBalls(0)}</div>
        </div>

        <div className="text-center min-w-0 flex items-center justify-center gap-2">
          <span className="font-mono-tabular text-[11px] sm:text-xs font-bold text-amber-300 shrink-0">
            {shotTimeLeft}s
          </span>
          <span className="text-[10px] sm:text-[11px] text-slate-300 truncate">
            {match.lastMessage}
          </span>
        </div>

        <div className={`min-w-0 flex items-center justify-end gap-1.5 ${match.currentPlayer === 1 ? 'opacity-100' : 'opacity-65'}`}>
          <div className="min-w-0 overflow-hidden hidden xs:block sm:block">{renderPlayerBalls(1)}</div>
          {match.currentPlayer === 1 && !hasMatchWinner && (
            <span className="text-[9px] font-bold text-emerald-300 shrink-0">●</span>
          )}
          <span className="text-[11px] sm:text-xs font-bold text-slate-100 truncate">
            {config.playerNames[1] || 'Player 2'}
          </span>
        </div>
      </div>

      {/* Table + Left-Side Pull Power & Cue Spin Controls (Maximized Table Area) */}
      <div className="flex-1 min-h-0 flex items-stretch gap-1 overflow-hidden">
        {/* LEFT EDGE: Cue Spin Pad Button + Pull-Back Power Meter */}
        <div className="w-8 sm:w-10 shrink-0 flex flex-col items-center justify-between gap-1 py-0.5 relative">
          <button
            type="button"
            onClick={() => {
              soundEngine.uiClick();
              setShowSpinPad((v) => !v);
            }}
            title="نقطة الضرب والـ Spin"
            className={`w-7 h-7 sm:w-8 sm:h-8 rounded-full border shadow-inner relative shrink-0 cursor-pointer transition active:scale-95 ${
              showSpinPad
                ? 'border-amber-300 ring-2 ring-amber-400/40'
                : 'border-slate-500/70 hover:border-amber-300'
            }`}
            style={{
              background: 'radial-gradient(circle at 32% 30%, #ffffff 0%, #e2e8f0 68%, #94a3b8 100%)',
            }}
          >
            <span
              className="w-2 h-2 rounded-full bg-rose-600 absolute -translate-x-1/2 -translate-y-1/2 pointer-events-none shadow-sm"
              style={{
                left: `${50 + spinUi.x * 32}%`,
                top: `${50 - spinUi.y * 32}%`,
              }}
            />
          </button>

          <span ref={powerPctRef} className="font-mono-tabular text-[9px] font-bold text-amber-300 leading-none">
            0%
          </span>

          <div
            ref={powerElRef}
            className={`flex-1 w-full rounded-xl border border-amber-400/35 bg-slate-900/90 relative overflow-hidden touch-none flex flex-col items-center justify-start p-0.5 ${
              isHumanTurn ? 'cursor-grab active:cursor-grabbing' : 'opacity-45 pointer-events-none'
            }`}
            title="اسحب للأسفل وأفلت للضرب"
          >
            <div
              ref={powerFillRef}
              className="w-full rounded-lg transition-none pointer-events-none"
              style={{
                height: '12%',
                background: 'linear-gradient(180deg, #34D399, #F59E0B)',
              }}
            />
            <div className="mt-auto text-[8px] font-bold text-slate-300 text-center leading-tight pb-0.5 pointer-events-none">
              PULL
            </div>
          </div>

          {showSpinPad && (
            <div className="absolute left-10 top-0 z-40 glass-panel rounded-2xl p-2.5 w-36 shadow-2xl border border-amber-400/30 flex flex-col items-center gap-2">
              <div className="flex items-center justify-between w-full text-[10px] font-bold text-amber-200">
                <span>التحكم بالدوران</span>
                <button
                  type="button"
                  onClick={() => {
                    spinRef.current = { x: 0, y: 0 };
                    setSpinUi({ x: 0, y: 0 });
                  }}
                  className="text-slate-400 hover:text-white cursor-pointer"
                  aria-label="تصفير الدوران"
                >
                  <RotateCcw className="w-3 h-3" />
                </button>
              </div>
              <div
                onPointerDown={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const nx = Math.max(-0.85, Math.min(0.85, ((e.clientX - rect.left) / rect.width - 0.5) * 2));
                  const ny = Math.max(-0.85, Math.min(0.85, -(((e.clientY - rect.top) / rect.height - 0.5) * 2)));
                  const mag = Math.hypot(nx, ny);
                  const clamped = mag > 0.85 ? { x: (nx / mag) * 0.85, y: (ny / mag) * 0.85 } : { x: nx, y: ny };
                  spinRef.current = clamped;
                  setSpinUi(clamped);
                }}
                className="w-24 h-24 rounded-full relative cursor-crosshair border-2 border-slate-400/50 shadow-inner touch-none"
                style={{
                  background: 'radial-gradient(circle at 35% 30%, #ffffff 0%, #e2e8f0 68%, #94a3b8 100%)',
                }}
              >
                <div className="absolute inset-x-3 top-1/2 h-px bg-slate-400/30 pointer-events-none" />
                <div className="absolute inset-y-3 left-1/2 w-px bg-slate-400/30 pointer-events-none" />
                <div
                  className="w-3.5 h-3.5 rounded-full bg-rose-600 border border-white shadow absolute -translate-x-1/2 -translate-y-1/2 pointer-events-none"
                  style={{
                    left: `${50 + spinUi.x * 42}%`,
                    top: `${50 - spinUi.y * 42}%`,
                  }}
                />
              </div>
              <button
                type="button"
                onClick={() => setShowSpinPad(false)}
                className="w-full py-1 rounded-lg bg-amber-500/20 border border-amber-400/30 text-[10px] font-bold text-amber-200 cursor-pointer"
              >
                تم
              </button>
            </div>
          )}
        </div>

        {/* CENTER: Closer High-DPI Table Canvas */}
        <div
          ref={containerRef}
          className="flex-1 min-w-0 min-h-0 relative flex items-center justify-center"
        >
          <canvas
            ref={canvasRef}
            className="w-full h-full touch-none block cursor-crosshair select-none"
            style={{
              touchAction: 'none',
              maxWidth: wrapW > 0 ? wrapW : '100%',
              maxHeight: wrapH > 0 ? wrapH : '100%',
            }}
          />
        </div>
      </div>

      {/* 10 Luxury Signature Cue Sticks Armory Modal */}
      {showArmory && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-4">
          <div className="glass-panel rounded-2xl w-full max-w-2xl max-h-[88%] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between gap-2 px-4 sm:px-5 py-3 border-b border-amber-400/15 shrink-0">
              <div className="min-w-0">
                <h3 className="font-display text-base sm:text-lg font-bold text-amber-100">
                  Signature Cue Armory
                </h3>
                <p className="text-[11px] font-mono-tabular text-slate-400 truncate">
                  10 Luxury Cues · Pocketed: {careerStats.ballsPocketed} · Wins: {careerStats.wins}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-400/35 text-xs font-mono-tabular font-bold text-amber-200">
                  {profile.coins.toLocaleString()} 🪙
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setArmoryToast(null);
                    setShowArmory(false);
                  }}
                  className="min-h-[44px] px-3 rounded-xl text-sm font-semibold text-slate-300 hover:text-white cursor-pointer"
                >
                  Done
                </button>
              </div>
            </div>
            {armoryToast && (
              <div className="mx-3 sm:mx-4 mt-2.5 px-3 py-2 rounded-xl bg-rose-500/15 border border-rose-400/35 text-xs font-semibold text-rose-200 text-center shrink-0">
                {armoryToast}
              </div>
            )}
            <div className="p-3 sm:p-4 grid grid-cols-1 sm:grid-cols-2 gap-2.5 overflow-y-auto custom-scroll">
              {CUE_ARMORY.map((cue) => {
                const itemKey = `cue:${cue.id}`;
                const unlocked =
                  isCueUnlocked(cue, careerStats) || isProfileItemUnlocked(profile, itemKey);
                const price = getItemPrice(itemKey);
                const active = cue.id === selectedCue.id;
                const previewSrc = getCuePreviewDataUrl(cue);
                return (
                  <button
                    key={cue.id}
                    type="button"
                    onClick={async () => {
                      if (unlocked) {
                        soundEngine.uiClick();
                        setSelectedCue(cue);
                        saveEquippedCueId(cue.id);
                        syncProfileUnlocks();
                        setArmoryToast(null);
                        setShowArmory(false);
                        return;
                      }
                      const res = await purchaseCosmeticItem(itemKey);
                      if (res.ok) {
                        soundEngine.winFanfare();
                        setSelectedCue(cue);
                        saveEquippedCueId(cue.id);
                        setArmoryToast(null);
                        setShowArmory(false);
                      } else {
                        soundEngine.uiClick();
                        setArmoryToast(res.error);
                        window.setTimeout(() => setArmoryToast(null), 2400);
                      }
                    }}
                    className={`w-full text-left rounded-xl p-3 border transition cursor-pointer ${
                      !unlocked
                        ? 'bg-slate-950/75 border-slate-800/85 hover:border-amber-400/45'
                        : active
                        ? 'bg-amber-500/15 border-amber-400/75 shadow-[0_0_18px_rgba(251,191,36,0.18)]'
                        : 'bg-slate-900/75 border-slate-800 hover:border-slate-600'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs sm:text-sm font-bold text-slate-100 truncate">
                          {cue.name}
                        </div>
                        <div className="text-[11px] text-slate-400 truncate">
                          {unlocked ? cue.subtitle : cue.unlockRequirementText}
                        </div>
                      </div>
                      {unlocked ? (
                        <span className="text-xs font-semibold text-amber-300 shrink-0">
                          {active ? 'Equipped' : 'Equip'}
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-lg bg-amber-500/15 border border-amber-400/35 text-[11px] font-bold text-amber-200 flex items-center gap-1 shrink-0 font-mono-tabular">
                          <Lock className="w-3 h-3" />
                          <span>{price} 🪙</span>
                        </span>
                      )}
                    </div>

                    {/* High-DPI Cached Cue Stick Artwork Preview */}
                    <div
                      className="mt-2 h-7 rounded-lg px-2 flex items-center justify-center border border-amber-900/40 overflow-hidden"
                      style={{
                        background:
                          'linear-gradient(180deg, #3D2111 0%, #261308 50%, #1C0D05 100%)',
                      }}
                    >
                      <img
                        src={previewSrc}
                        alt={cue.name}
                        draggable={false}
                        className="w-full h-5 object-contain pointer-events-none select-none"
                      />
                    </div>

                    <div className="mt-2 grid grid-cols-4 gap-1 text-[10px] text-slate-300 font-mono-tabular">
                      <span>PWR {Math.round(cue.powerMultiplier * 100)}</span>
                      <span>AIM {Math.round(cue.aimLength * 42)}</span>
                      <span>SPIN {Math.round(cue.spinControl * 72)}</span>
                      <span>TIME {cue.shotTimerSec}s</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Match Winner Overlay */}
      {isRoomSynced && (match.winner === 0 || match.winner === 1) && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="glass-panel rounded-2xl w-full max-w-sm p-6 text-center space-y-4">
            <Trophy className="w-12 h-12 text-amber-300 mx-auto" />
            <h3 className="font-display text-2xl font-bold text-amber-100">
              {config.playerNames[match.winner] || `Player ${match.winner + 1}`} Wins
            </h3>
            <p className="text-sm text-slate-300">{match.winReason}</p>
            <div className="flex gap-2.5 pt-2">
              <button
                type="button"
                onClick={onExit}
                className="flex-1 min-h-[44px] rounded-xl border border-slate-700 text-sm font-semibold text-slate-200 hover:bg-white/5 cursor-pointer"
              >
                Lobby
              </button>
              <button
                type="button"
                onClick={handleRestart}
                className="flex-1 min-h-[44px] rounded-xl gold-button text-sm cursor-pointer"
              >
                Play Again
              </button>
            </div>
          </div>
        </div>
      )}
      <TableCustomizerPopover
        isOpen={showTableCustomizer}
        onClose={() => setShowTableCustomizer(false)}
        showTableFelt
        showVictoryFx
        titleAr="لون الطاولة وتأثير الفوز"
      />
    </div>
  );

  return (
    <GameShell
      title="8-Ball Pool"
      config={config}
      statusBanner={match.lastMessage}
      victoryActive={isRoomSynced && hasMatchWinner}
      onExit={onExit}
      onRestart={handleRestart}
      headerRightExtra={
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => {
              soundEngine.uiClick();
              setCameraMode((prev) => (prev === 'close' ? 'full' : 'close'));
            }}
            aria-label={cameraMode === 'close' ? 'عرض الطاولة كاملة' : 'تقريب الرؤية'}
            className={`min-h-[40px] px-2.5 rounded-xl text-xs font-bold border flex items-center gap-1 cursor-pointer whitespace-nowrap ${
              cameraMode === 'close'
                ? 'text-cyan-200 bg-cyan-500/15 border-cyan-400/40'
                : 'text-slate-200 bg-slate-900/75 border-slate-700 hover:border-amber-400/35'
            }`}
          >
            {cameraMode === 'close' ? (
              <>
                <Minimize2 className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                <span>قريب</span>
              </>
            ) : (
              <>
                <Maximize2 className="w-3.5 h-3.5 text-slate-300 shrink-0" />
                <span>كامل</span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              soundEngine.uiClick();
              setShowTableCustomizer(true);
            }}
            aria-label="لون الطاولة"
            className="min-h-[40px] px-2.5 rounded-xl text-xs font-bold text-amber-100 bg-slate-900/75 border border-amber-400/35 hover:bg-amber-500/15 flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <Palette className="w-4 h-4 text-emerald-300 shrink-0" />
            <span className="hidden sm:inline">لون الطاولة</span>
          </button>
          <button
            type="button"
            onClick={() => {
              soundEngine.uiClick();
              setShowArmory(true);
            }}
            className="min-h-[40px] px-2.5 rounded-xl text-xs font-medium text-amber-200 hover:bg-white/5 flex items-center gap-1 cursor-pointer"
          >
            <Sparkles className="w-4 h-4" />
            <span className="hidden sm:inline">Cues</span>
          </button>
        </div>
      }
    >
      {arenaContent}
    </GameShell>
  );
};
