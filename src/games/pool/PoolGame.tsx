import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Crosshair,
  Lock,
  Palette,
  RotateCcw,
  Sparkles,
  Trophy,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { GameLaunchConfig, RoomData } from '../../types/game';
import { GameShell } from '../../components/GameShell';
import { useElementSize } from '../../hooks/useElementSize';
import { soundEngine } from '../../utils/soundEngine';
import { subscribeToRoom, updateRoomState } from '../../services/roomService';
import { awardMatchXp, syncProfileUnlocks } from '../../services/playerProfileService';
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
  FeltTheme,
  PocketDropAnim,
  PoolBall,
  PoolCareerStats,
  PoolMatchState,
  ShotRecord,
  SpinOffset,
} from './types';

interface Props {
  config: GameLaunchConfig;
  onExit: () => void;
}

const RAIL_PAD = 42;
const FULL_W = TABLE_W + RAIL_PAD * 2;
const FULL_H = TABLE_H + RAIL_PAD * 2;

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
  const [careerStats, setCareerStats] = useState<PoolCareerStats>(() => loadPoolCareerStats());
  const [selectedCue, setSelectedCue] = useState<CueStickSpec>(() => {
    const stats = loadPoolCareerStats();
    const id = loadEquippedCueId(stats);
    return CUE_ARMORY.find((c) => c.id === id) || CUE_ARMORY[0];
  });
  const [unlockToast, setUnlockToast] = useState<string | null>(null);
  const [match, setMatch] = useState<PoolMatchState>(() =>
    createInitialMatchState(config.playerNames)
  );
  const [feltTheme, setFeltTheme] = useState<FeltTheme>('emerald');
  const [showArmory, setShowArmory] = useState(false);
  const [showSpinPad, setShowSpinPad] = useState(false);
  const [spin, setSpin] = useState<SpinOffset>({ x: 0, y: 0 });
  const [isShooting, setIsShooting] = useState<boolean>(false);
  const [shotTimeLeft, setShotTimeLeft] = useState<number>(selectedCue.shotTimerSec);
  const [muted, setMuted] = useState<boolean>(() => soundEngine.isMuted());

  // Automatic Portrait -> CSS 90deg Landscape Fallback detection
  const [isPortraitFallback, setIsPortraitFallback] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerHeight > window.innerWidth : false
  );

  // DOM element refs for native zero-React-render pointer pipeline
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wheelElRef = useRef<HTMLDivElement | null>(null);
  const wheelTicksRef = useRef<HTMLDivElement | null>(null);
  const aimDegRef = useRef<HTMLSpanElement | null>(null);
  const powerElRef = useRef<HTMLDivElement | null>(null);
  const powerFillRef = useRef<HTMLDivElement | null>(null);
  const powerPctRef = useRef<HTMLSpanElement | null>(null);
  const spinPadElRef = useRef<HTMLDivElement | null>(null);
  const spinPadDotRef = useRef<HTMLDivElement | null>(null);
  const spinBtnDotRef = useRef<HTMLSpanElement | null>(null);
  const { ref: containerRef, width: wrapW, height: wrapH } = useElementSize<HTMLDivElement>();

  // Mutable 60/120 FPS state refs (never trigger React re-renders during drag)
  const simBallsRef = useRef<PoolBall[]>(match.balls.map((b) => ({ ...b })));
  const droppingBallsRef = useRef<PocketDropAnim[]>([]);
  const isSimulatingRef = useRef<boolean>(false);
  const aimAngleRef = useRef<number>(0);
  const targetAimAngleRef = useRef<number>(0);
  const aimLerpFactorRef = useRef<number>(0.85);
  const lastDisplayedDegRef = useRef<number>(-1);
  const pullPowerRef = useRef<number>(0);
  const spinRef = useRef<SpinOffset>({ x: 0, y: 0 });
  const matchRef = useRef<PoolMatchState>(match);
  const careerStatsRef = useRef<PoolCareerStats>(careerStats);
  const selectedCueRef = useRef<CueStickSpec>(selectedCue);
  const feltThemeRef = useRef<FeltTheme>(feltTheme);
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
    wheelPointerId: number | null;
    wheelLastLocalY: number;
    powerPointerId: number | null;
    powerStartLocalY: number;
    spinPointerId: number | null;
  }>({
    canvasPointerId: null,
    draggingCueBall: false,
    draggingAim: false,
    wheelPointerId: null,
    wheelLastLocalY: 0,
    powerPointerId: null,
    powerStartLocalY: 0,
    spinPointerId: null,
  });

  const isHumanTurn =
    match.winner === null &&
    !isShooting &&
    (config.mode === 'local' ||
      (config.mode === 'ai' && match.currentPlayer === 0) ||
      (config.mode === 'online' && match.currentPlayer === (config.localPlayerIndex ?? 0)));

  matchRef.current = match;
  spinRef.current = spin;
  careerStatsRef.current = careerStats;
  selectedCueRef.current = selectedCue;
  feltThemeRef.current = feltTheme;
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

  // Helper to update Spin Dot DOM directly during drag
  const syncSpinDom = useCallback((nx: number, ny: number) => {
    spinRef.current = { x: nx, y: ny };
    if (spinPadDotRef.current) {
      spinPadDotRef.current.style.left = `${50 + nx * 42}%`;
      spinPadDotRef.current.style.top = `${50 - ny * 42}%`;
    }
    if (spinBtnDotRef.current) {
      spinBtnDotRef.current.style.transform = `translate(${nx * 11}px, ${-ny * 11}px)`;
    }
  }, []);

  // 1. Native Landscape Lock on Mount + Clean Unlock on Unmount + Portrait Fallback Detection
  useEffect(() => {
    let enteredFullscreen = false;

    const lockLandscape = async () => {
      try {
        const docEl = document.documentElement;
        if (document.fullscreenEnabled && !document.fullscreenElement && docEl.requestFullscreen) {
          await docEl.requestFullscreen().catch(() => {});
          enteredFullscreen = Boolean(document.fullscreenElement);
        }
        const orient = (
          screen as unknown as {
            orientation?: { lock?: (mode: string) => Promise<void>; unlock?: () => void };
          }
        ).orientation;
        if (orient?.lock) {
          await orient.lock('landscape').catch(() => {});
        }
      } catch {
        // Fallback CSS rotation handles portrait-locked mobile browsers cleanly
      }
    };

    lockLandscape();

    const checkViewport = () => {
      const portrait = window.innerHeight > window.innerWidth;
      setIsPortraitFallback(portrait);
    };
    checkViewport();

    const ro = new ResizeObserver(checkViewport);
    ro.observe(document.documentElement);
    window.addEventListener('resize', checkViewport);
    window.addEventListener('orientationchange', checkViewport);

    return () => {
      ro.disconnect();
      window.removeEventListener('resize', checkViewport);
      window.removeEventListener('orientationchange', checkViewport);
      try {
        const orient = (
          screen as unknown as { orientation?: { unlock?: () => void } }
        ).orientation;
        orient?.unlock?.();
        if (enteredFullscreen && document.fullscreenElement && document.exitFullscreen) {
          document.exitFullscreen().catch(() => {});
        }
      } catch {
        // ignore unlock errors
      }
    };
  }, []);

  const recordCareerProgress = useCallback(
    (ballsCount: number, didHumanWin: boolean) => {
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
    []
  );

  const matchXpAwardedRef = useRef(false);
  useEffect(() => {
    if (match.winner === null) {
      matchXpAwardedRef.current = false;
      return;
    }
    if (matchXpAwardedRef.current) return;
    matchXpAwardedRef.current = true;
    const won =
      config.mode === 'local' ||
      (config.mode === 'ai' && match.winner === 0) ||
      (config.mode === 'online' && match.winner === (config.localPlayerIndex ?? 0));
    awardMatchXp({
      gameId: 'pool',
      won,
      matchKey: `pool-${config.roomCode || 'local'}-${match.turnId}-${match.winner}`,
    });
  }, [match.winner, match.turnId, config.mode, config.roomCode, config.localPlayerIndex]);

  useEffect(() => {
    if (!unlockToast) return;
    const t = setTimeout(() => setUnlockToast(null), 3500);
    return () => clearTimeout(t);
  }, [unlockToast]);

  const handleRestart = useCallback(async () => {
    const fresh = createInitialMatchState(config.playerNames);
    simBallsRef.current = fresh.balls.map((b) => ({ ...b }));
    droppingBallsRef.current = [];
    isSimulatingRef.current = false;
    setIsShooting(false);
    aimAngleRef.current = 0;
    targetAimAngleRef.current = 0;
    syncPowerDom(0);
    setSpin({ x: 0, y: 0 });
    syncSpinDom(0, 0);
    setMatch(fresh);
    setShotTimeLeft(selectedCueRef.current.shotTimerSec);
    if (config.mode === 'online' && config.roomCode) {
      await updateRoomState(config.roomCode, {
        status: 'playing',
        gameState: fresh,
        turnStartedAt: Date.now(),
      });
    }
  }, [config, syncPowerDom, syncSpinDom]);

  useEffect(() => {
    if (config.mode !== 'online' || !config.roomCode) return;
    const unsub = subscribeToRoom<PoolMatchState>(
      config.roomCode,
      (room: RoomData<PoolMatchState> | null) => {
        if (!room) return;
        if (!room.gameState && config.isHost) {
          const seeded = { ...matchRef.current, turnId: Math.max(1, matchRef.current.turnId) };
          setMatch(seeded);
          updateRoomState(config.roomCode!, {
            gameState: seeded,
            status: 'playing',
            turnStartedAt: Date.now(),
          });
          return;
        }
        if (
          room.gameState &&
          room.gameState.turnId > matchRef.current.turnId &&
          !isSimulatingRef.current
        ) {
          simBallsRef.current = room.gameState.balls.map((b) => ({ ...b }));
          setMatch(room.gameState);
          setShotTimeLeft(selectedCueRef.current.shotTimerSec);
        }
      }
    );
    return () => unsub();
  }, [config.mode, config.roomCode, config.isHost]);

  const fireShot = useCallback(
    (angle: number, power: number, appliedSpin: SpinOffset) => {
      if (isSimulatingRef.current || matchRef.current.winner !== null) return;
      const cue = simBallsRef.current.find((b) => b.id === 0);
      if (!cue || cue.pocketed) return;

      const activeCue = selectedCueRef.current;
      const clampedPower = Math.max(0.12, Math.min(1, power));
      const speed = clampedPower * 1280 * activeCue.powerMultiplier;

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
      setShowSpinPad(false);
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
    if (match.winner !== null || isShooting) return;
    const iv = setInterval(() => {
      setShotTimeLeft((prev) => {
        if (prev <= 1) {
          if (isHumanTurnRef.current) {
            const opp: 0 | 1 = matchRef.current.currentPlayer === 0 ? 1 : 0;
            const oppName = config.playerNames[opp] || `Player ${opp + 1}`;
            const nextState: PoolMatchState = {
              ...matchRef.current,
              currentPlayer: opp,
              ballInHand: true,
              foulReason: 'Shot clock expired!',
              lastMessage: `Time expired! ${oppName} has Ball-in-Hand.`,
              turnId: matchRef.current.turnId + 1,
            };
            soundEngine.foulBuzz();
            setMatch(nextState);
            if (config.mode === 'online' && config.roomCode) {
              updateRoomState(config.roomCode, { gameState: nextState, turnStartedAt: Date.now() });
            }
          }
          return selectedCueRef.current.shotTimerSec;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(iv);
  }, [match.winner, isShooting, config]);

  // Smart AI Turn trigger
  useEffect(() => {
    if (config.mode !== 'ai') return;
    if (match.winner !== null || match.currentPlayer !== 1 || isShooting) return;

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

  // Zero-Latency Native { passive: false } Pointer Pipeline for Canvas, Fine-Tune Wheel, and Power Meter
  useEffect(() => {
    const canvasEl = canvasRef.current;
    const wheelEl = wheelElRef.current;
    const powerEl = powerElRef.current;
    if (!canvasEl || !wheelEl || !powerEl) return;

    const pointerToTable = (clientX: number, clientY: number) => {
      const local = mapClientToLocal(canvasEl, clientX, clientY, isPortraitFallbackRef.current);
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

      if (matchRef.current.ballInHand && Math.hypot(pt.x - cue.x, pt.y - cue.y) < BALL_R * 2.8) {
        pointerStateRef.current.draggingCueBall = true;
        return;
      }

      pointerStateRef.current.draggingAim = true;
      aimLerpFactorRef.current = 0.85;
      const ang = Math.atan2(pt.y - cue.y, pt.x - cue.x);
      targetAimAngleRef.current = ang;
      aimAngleRef.current = ang;
    };

    const onCanvasMove = (e: PointerEvent) => {
      if (pointerStateRef.current.canvasPointerId !== e.pointerId) return;
      if (!isHumanTurnRef.current || isSimulatingRef.current) return;
      e.preventDefault();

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
        aimLerpFactorRef.current = 0.85;
        targetAimAngleRef.current = Math.atan2(pt.y - cue.y, pt.x - cue.x);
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

    // Right-Edge Fine-Tune Aim Wheel (1.0 lerp exact micro-step)
    const onWheelDown = (e: PointerEvent) => {
      if (!isHumanTurnRef.current || isSimulatingRef.current) return;
      e.preventDefault();
      wheelEl.setPointerCapture(e.pointerId);
      pointerStateRef.current.wheelPointerId = e.pointerId;
      pointerStateRef.current.wheelLastLocalY = getLocalSliderY(e.clientX, e.clientY);
    };

    const onWheelMove = (e: PointerEvent) => {
      if (pointerStateRef.current.wheelPointerId !== e.pointerId) return;
      if (!isHumanTurnRef.current || isSimulatingRef.current) return;
      e.preventDefault();
      const curY = getLocalSliderY(e.clientX, e.clientY);
      const dy = curY - pointerStateRef.current.wheelLastLocalY;
      pointerStateRef.current.wheelLastLocalY = curY;

      aimLerpFactorRef.current = 1.0;
      const next = targetAimAngleRef.current + dy * 0.0018;
      targetAimAngleRef.current = next;
      aimAngleRef.current = next;
    };

    const onWheelUp = (e: PointerEvent) => {
      if (pointerStateRef.current.wheelPointerId !== e.pointerId) return;
      pointerStateRef.current.wheelPointerId = null;
      if (wheelEl.hasPointerCapture(e.pointerId)) {
        wheelEl.releasePointerCapture(e.pointerId);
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

    wheelEl.addEventListener('pointerdown', onWheelDown, opts);
    wheelEl.addEventListener('pointermove', onWheelMove, opts);
    wheelEl.addEventListener('pointerup', onWheelUp, opts);
    wheelEl.addEventListener('pointercancel', onWheelUp, opts);

    powerEl.addEventListener('pointerdown', onPowerDown, opts);
    powerEl.addEventListener('pointermove', onPowerMove, opts);
    powerEl.addEventListener('pointerup', onPowerUp, opts);
    powerEl.addEventListener('pointercancel', onPowerUp, opts);

    return () => {
      canvasEl.removeEventListener('pointerdown', onCanvasDown);
      canvasEl.removeEventListener('pointermove', onCanvasMove);
      canvasEl.removeEventListener('pointerup', onCanvasUp);
      canvasEl.removeEventListener('pointercancel', onCanvasUp);

      wheelEl.removeEventListener('pointerdown', onWheelDown);
      wheelEl.removeEventListener('pointermove', onWheelMove);
      wheelEl.removeEventListener('pointerup', onWheelUp);
      wheelEl.removeEventListener('pointercancel', onWheelUp);

      powerEl.removeEventListener('pointerdown', onPowerDown);
      powerEl.removeEventListener('pointermove', onPowerMove);
      powerEl.removeEventListener('pointerup', onPowerUp);
      powerEl.removeEventListener('pointercancel', onPowerUp);
    };
  }, [syncPowerDom]);

  // Native { passive: false } Pointer Pipeline for Spin Ball Pad when open
  useEffect(() => {
    const padEl = spinPadElRef.current;
    if (!showSpinPad || !padEl) return;

    const applySpinFromPointer = (clientX: number, clientY: number) => {
      const local = mapClientToLocal(padEl, clientX, clientY, isPortraitFallbackRef.current);
      const nx = Math.max(-0.88, Math.min(0.88, (local.x / Math.max(1, local.w) - 0.5) * 2));
      const ny = Math.max(-0.88, Math.min(0.88, -(local.y / Math.max(1, local.h) - 0.5) * 2));
      syncSpinDom(nx, ny);
    };

    const onPadDown = (e: PointerEvent) => {
      e.preventDefault();
      padEl.setPointerCapture(e.pointerId);
      pointerStateRef.current.spinPointerId = e.pointerId;
      applySpinFromPointer(e.clientX, e.clientY);
    };

    const onPadMove = (e: PointerEvent) => {
      if (pointerStateRef.current.spinPointerId !== e.pointerId) return;
      e.preventDefault();
      applySpinFromPointer(e.clientX, e.clientY);
    };

    const onPadUp = (e: PointerEvent) => {
      if (pointerStateRef.current.spinPointerId !== e.pointerId) return;
      pointerStateRef.current.spinPointerId = null;
      if (padEl.hasPointerCapture(e.pointerId)) {
        padEl.releasePointerCapture(e.pointerId);
      }
      setSpin(spinRef.current);
    };

    const opts: AddEventListenerOptions = { passive: false };
    padEl.addEventListener('pointerdown', onPadDown, opts);
    padEl.addEventListener('pointermove', onPadMove, opts);
    padEl.addEventListener('pointerup', onPadUp, opts);
    padEl.addEventListener('pointercancel', onPadUp, opts);

    return () => {
      padEl.removeEventListener('pointerdown', onPadDown);
      padEl.removeEventListener('pointermove', onPadMove);
      padEl.removeEventListener('pointerup', onPadUp);
      padEl.removeEventListener('pointercancel', onPadUp);
    };
  }, [showSpinPad, syncSpinDom]);

  // Main 60/120 FPS Physics + High-DPI Cached Sprite Canvas Render Loop
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();

    const renderFrame = (now: number) => {
      const dt = Math.min(0.032, (now - lastTime) / 1000);
      lastTime = now;

      // Smooth shortest-arc cue angle interpolation (0.85 swipe / 1.0 fine-tune wheel)
      const curAngle = aimAngleRef.current;
      const targetAngle = targetAimAngleRef.current;
      const diff = Math.atan2(Math.sin(targetAngle - curAngle), Math.cos(targetAngle - curAngle));
      if (Math.abs(diff) > 0.00015) {
        aimAngleRef.current = curAngle + diff * aimLerpFactorRef.current;
      } else {
        aimAngleRef.current = targetAngle;
      }

      // Direct DOM update for degree label & fine-tune wheel ticks (zero React re-renders)
      const deg = Math.round((((aimAngleRef.current * 180) / Math.PI) % 360 + 360) % 360);
      if (deg !== lastDisplayedDegRef.current) {
        lastDisplayedDegRef.current = deg;
        if (aimDegRef.current) {
          aimDegRef.current.textContent = `${deg}°`;
        }
      }
      if (wheelTicksRef.current) {
        wheelTicksRef.current.style.transform = `translateY(${((aimAngleRef.current * 110) % 14).toFixed(2)}px)`;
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
          simBallsRef.current = nextState.balls.map((b) => ({ ...b }));
          setMatch(nextState);
          setSpin({ x: 0, y: 0 });
          syncSpinDom(0, 0);

          const humanActor =
            config.mode === 'local' ||
            (config.mode === 'ai' && prevPlayer === 0) ||
            (config.mode === 'online' && prevPlayer === (config.localPlayerIndex ?? 0));
          const humanWon =
            nextState.winner !== null &&
            (config.mode === 'local' ||
              (config.mode === 'ai' && nextState.winner === 0) ||
              (config.mode === 'online' && nextState.winner === (config.localPlayerIndex ?? 0)));
          recordCareerProgress(
            humanActor ? shotRecordRef.current.pocketedBallIds.length : 0,
            humanWon
          );

          if (nextState.foulReason) soundEngine.foulBuzz();
          if (nextState.winner !== null) soundEngine.winFanfare();
          if (config.mode === 'online' && config.roomCode) {
            updateRoomState(config.roomCode, {
              gameState: nextState,
              status: nextState.winner !== null ? 'finished' : 'playing',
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
            ctx.save();
            ctx.scale(dpr, dpr);

            const scaleX = cssW / FULL_W;
            const scaleY = cssH / FULL_H;
            const scale = Math.min(scaleX, scaleY);
            const offsetX = (cssW - FULL_W * scale) / 2;
            const offsetY = (cssH - FULL_H * scale) / 2;
            ctx.translate(offsetX, offsetY);
            ctx.scale(scale, scale);

            drawWoodGrainRails(ctx);

            ctx.save();
            ctx.translate(RAIL_PAD, RAIL_PAD);

            const feltGrad = ctx.createRadialGradient(
              TABLE_W / 2,
              TABLE_H / 2,
              40,
              TABLE_W / 2,
              TABLE_H / 2,
              TABLE_W * 0.62
            );
            if (feltThemeRef.current === 'emerald') {
              feltGrad.addColorStop(0, '#188250');
              feltGrad.addColorStop(0.68, '#0F5936');
              feltGrad.addColorStop(1, '#083620');
            } else {
              feltGrad.addColorStop(0, '#2266B5');
              feltGrad.addColorStop(0.68, '#13427C');
              feltGrad.addColorStop(1, '#092447');
            }
            ctx.fillStyle = feltGrad;
            ctx.beginPath();
            ctx.roundRect(0, 0, TABLE_W, TABLE_H, 10);
            ctx.fill();

            ctx.strokeStyle = 'rgba(0, 0, 0, 0.5)';
            ctx.lineWidth = 10;
            ctx.strokeRect(0, 0, TABLE_W, TABLE_H);

            ctx.strokeStyle = feltThemeRef.current === 'emerald' ? '#1E9B60' : '#2E7DD1';
            ctx.lineWidth = 2.2;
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
              drawDiamondSight(ctx, sx, -21, true);
              drawDiamondSight(ctx, sx, TABLE_H + 21, true);
            });
            [125, 250, 375].forEach((sy) => {
              drawDiamondSight(ctx, -21, sy, false);
              drawDiamondSight(ctx, TABLE_W + 21, sy, false);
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

            const cueBall = simBallsRef.current.find((b) => b.id === 0);
            const activeCue = selectedCueRef.current;

            if (
              cueBall &&
              !cueBall.pocketed &&
              !isSimulatingRef.current &&
              matchRef.current.winner === null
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
                ctx.strokeStyle = 'rgba(255, 255, 255, 0.78)';
                ctx.lineWidth = 1.8;
                ctx.setLineDash([7, 6]);
                ctx.beginPath();
                ctx.moveTo(cueBall.x, cueBall.y);
                ctx.lineTo(preview.cueEndX, preview.cueEndY);
                ctx.stroke();
                ctx.setLineDash([]);

                if (preview.targetBallId !== null) {
                  ctx.strokeStyle = 'rgba(255, 255, 255, 0.6)';
                  ctx.lineWidth = 1.6;
                  ctx.beginPath();
                  ctx.arc(preview.ghostX, preview.ghostY, BALL_R, 0, Math.PI * 2);
                  ctx.stroke();

                  const targetObj = simBallsRef.current.find((b) => b.id === preview.targetBallId);
                  if (targetObj) {
                    const legalHit =
                      matchRef.current.playerGroups[matchRef.current.currentPlayer] === null ||
                      getBallGroup(targetObj.id) ===
                        matchRef.current.playerGroups[matchRef.current.currentPlayer] ||
                      targetObj.id === 8;
                    ctx.strokeStyle = legalHit
                      ? 'rgba(251, 191, 36, 0.9)'
                      : 'rgba(244, 63, 94, 0.9)';
                    ctx.lineWidth = 2.3;
                    ctx.beginPath();
                    ctx.moveTo(targetObj.x, targetObj.y);
                    ctx.lineTo(preview.objectEndX, preview.objectEndY);
                    ctx.stroke();
                  }

                  ctx.strokeStyle = 'rgba(255, 255, 255, 0.36)';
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
              matchRef.current.winner === null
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
  }, [config.playerNames, config.mode, config.roomCode, config.localPlayerIndex, recordCareerProgress, syncSpinDom]);

  const solidsLeft = match.balls.filter((b) => !b.pocketed && b.id >= 1 && b.id <= 7);
  const stripesLeft = match.balls.filter((b) => !b.pocketed && b.id >= 9 && b.id <= 15);
  const renderPlayerBalls = (idx: 0 | 1) => {
    const grp = match.playerGroups[idx];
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

  const handleToggleMute = () => {
    const next = soundEngine.toggleMute();
    setMuted(next);
  };

  const arenaContent = (
    <div
      className={
        isPortraitFallback
          ? 'flex flex-col bg-[#0B1120] select-none overflow-hidden'
          : 'flex-1 min-h-0 flex flex-col p-1.5 sm:p-3 gap-1.5 sm:gap-2 overflow-hidden relative'
      }
      style={
        isPortraitFallback
          ? {
              position: 'fixed',
              top: '50%',
              left: '50%',
              width: '100dvh',
              height: '100dvw',
              transform: 'translate(-50%, -50%) rotate(90deg)',
              transformOrigin: 'center center',
              zIndex: 35,
              paddingTop: 'max(4px, env(safe-area-inset-left))',
              paddingBottom: 'max(6px, env(safe-area-inset-right))',
              paddingLeft: 'max(8px, env(safe-area-inset-bottom))',
              paddingRight: 'max(8px, env(safe-area-inset-top))',
              gap: '6px',
            }
          : undefined
      }
    >
      {/* Compact Top Bar inside CSS-Rotated Landscape Fallback */}
      {isPortraitFallback && (
        <div className="h-10 shrink-0 px-2 rounded-xl border border-amber-400/15 bg-slate-950/85 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <button
              type="button"
              onClick={() => {
                soundEngine.uiClick();
                onExit();
              }}
              aria-label="Back to Lobby"
              className="min-h-[44px] min-w-[44px] px-2 flex items-center justify-center gap-1 rounded-xl text-slate-300 hover:text-amber-200 hover:bg-white/5 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span className="text-xs font-semibold">Lobby</span>
            </button>
            <span className="font-display text-sm font-bold text-amber-100 truncate">
              8-Ball Pool
            </span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => {
                soundEngine.uiClick();
                setFeltTheme((t) => (t === 'emerald' ? 'tournamentBlue' : 'emerald'));
              }}
              aria-label="Toggle Felt Color"
              className="min-h-[44px] px-2.5 rounded-xl text-xs font-medium text-slate-200 hover:bg-white/5 flex items-center gap-1 cursor-pointer"
            >
              <Palette className="w-4 h-4 text-emerald-300" />
              <span>Felt</span>
            </button>
            <button
              type="button"
              onClick={() => {
                soundEngine.uiClick();
                setShowArmory(true);
              }}
              aria-label="Cue Stick Armory"
              className="min-h-[44px] px-2.5 rounded-xl text-xs font-medium text-amber-200 hover:bg-white/5 flex items-center gap-1 cursor-pointer"
            >
              <Sparkles className="w-4 h-4" />
              <span>Cues</span>
            </button>
            {config.mode !== 'online' && (
              <button
                type="button"
                onClick={() => {
                  soundEngine.uiClick();
                  handleRestart();
                }}
                aria-label="Restart Game"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-300 hover:text-amber-200 hover:bg-white/5 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={handleToggleMute}
              aria-label={muted ? 'Unmute Sound' : 'Mute Sound'}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-300 hover:text-amber-200 hover:bg-white/5 cursor-pointer"
            >
              {muted ? (
                <VolumeX className="w-4 h-4 text-rose-400" />
              ) : (
                <Volume2 className="w-4 h-4 text-emerald-300" />
              )}
            </button>
          </div>
        </div>
      )}

      {/* Unlock Toast */}
      {unlockToast && (
        <div className="absolute top-14 left-1/2 -translate-x-1/2 z-40 glass-panel rounded-xl px-4 py-2 text-xs font-bold text-amber-200 shadow-xl pointer-events-none whitespace-nowrap">
          {unlockToast}
        </div>
      )}

      {/* Compact Player & Turn HUD */}
      <div className="shrink-0 grid grid-cols-3 items-center gap-2 px-2 sm:px-4 py-1 sm:py-1.5 rounded-xl glass-card">
        <div className={`min-w-0 ${match.currentPlayer === 0 ? 'opacity-100' : 'opacity-65'}`}>
          <div className="flex items-center gap-1.5">
            <span className="text-xs sm:text-sm font-bold text-slate-100 truncate">
              {config.playerNames[0] || 'Player 1'}
            </span>
            {match.currentPlayer === 0 && match.winner === null && (
              <span className="text-[10px] font-semibold text-emerald-300 shrink-0">· TURN</span>
            )}
          </div>
          <div className="mt-0.5">{renderPlayerBalls(0)}</div>
        </div>

        <div className="text-center min-w-0">
          <div className="font-mono-tabular text-xs sm:text-base font-bold text-amber-300">
            {shotTimeLeft}s
          </div>
          <div className="text-[10px] sm:text-[11px] text-slate-300 truncate">
            {match.lastMessage}
          </div>
        </div>

        <div className={`min-w-0 text-right ${match.currentPlayer === 1 ? 'opacity-100' : 'opacity-65'}`}>
          <div className="flex items-center justify-end gap-1.5">
            {match.currentPlayer === 1 && match.winner === null && (
              <span className="text-[10px] font-semibold text-emerald-300 shrink-0">TURN ·</span>
            )}
            <span className="text-xs sm:text-sm font-bold text-slate-100 truncate">
              {config.playerNames[1] || 'Player 2'}
            </span>
          </div>
          <div className="mt-0.5 flex justify-end">{renderPlayerBalls(1)}</div>
        </div>
      </div>

      {/* Table + Side Controls (Left: Spin & Pull Power | Right: Vertical Fine-Tune Aim Wheel) */}
      <div className="flex-1 min-h-0 flex items-stretch gap-1.5 sm:gap-3 overflow-hidden">
        {/* LEFT EDGE: Cue-Ball Spin (English) Button + Pull-Back Power Meter */}
        <div className="w-11 sm:w-14 shrink-0 flex flex-col items-center justify-between gap-1.5 py-0.5">
          <button
            type="button"
            onClick={() => {
              soundEngine.uiClick();
              setShowSpinPad((s) => !s);
            }}
            aria-label="Cue Ball Spin Control"
            className={`w-11 h-11 rounded-full bg-gradient-to-br from-white to-slate-300 border-2 shadow-lg flex items-center justify-center relative cursor-pointer shrink-0 ${
              showSpinPad ? 'border-amber-300 ring-2 ring-amber-400/50' : 'border-amber-400/70'
            }`}
          >
            <span className="absolute inset-2 rounded-full border border-slate-400/40 pointer-events-none" />
            <span
              ref={spinBtnDotRef}
              className="w-2.5 h-2.5 rounded-full bg-rose-600 border border-white/80 absolute"
              style={{
                transform: `translate(${spin.x * 11}px, ${-spin.y * 11}px)`,
              }}
            />
          </button>

          <span ref={powerPctRef} className="font-mono-tabular text-[10px] font-bold text-amber-300">
            0%
          </span>

          <div
            ref={powerElRef}
            className={`flex-1 w-full rounded-xl border border-amber-400/35 bg-slate-900/90 relative overflow-hidden touch-none flex flex-col items-center justify-start p-1.5 ${
              isHumanTurn ? 'cursor-grab active:cursor-grabbing' : 'opacity-45 pointer-events-none'
            }`}
            title="Pull down & release to shoot"
          >
            <div
              ref={powerFillRef}
              className="w-full rounded-lg transition-none pointer-events-none"
              style={{
                height: '12%',
                background: 'linear-gradient(180deg, #34D399, #F59E0B)',
              }}
            />
            <div className="mt-auto text-[9px] font-bold text-slate-300 text-center leading-tight pb-0.5 pointer-events-none">
              PULL
            </div>
          </div>
        </div>

        {/* CENTER: High-DPI Table Canvas */}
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

          {/* Floating Interactive Cue-Ball Spin (English) Selector */}
          {showSpinPad && (
            <div className="absolute left-1 sm:left-2 top-1 sm:top-2 z-30 glass-panel rounded-2xl p-3 w-52 max-w-[calc(100%-8px)] max-h-[calc(100%-8px)] overflow-y-auto custom-scroll">
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-xs font-semibold text-amber-200">Cue Spin (English)</span>
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.uiClick();
                    setSpin({ x: 0, y: 0 });
                    syncSpinDom(0, 0);
                  }}
                  className="min-h-[44px] px-2 text-xs font-medium text-slate-300 hover:text-white cursor-pointer"
                >
                  Center
                </button>
              </div>

              <div
                ref={spinPadElRef}
                className="w-28 h-28 mx-auto rounded-full bg-gradient-to-br from-white via-slate-100 to-slate-300 border-2 border-amber-400/60 relative cursor-crosshair touch-none shadow-inner"
                style={{ touchAction: 'none' }}
              >
                <div className="absolute inset-4 rounded-full border border-slate-300/70 pointer-events-none" />
                <div className="absolute inset-x-0 top-1/2 h-px bg-slate-300/80 pointer-events-none" />
                <div className="absolute inset-y-0 left-1/2 w-px bg-slate-300/80 pointer-events-none" />
                <div
                  ref={spinPadDotRef}
                  className="w-4 h-4 rounded-full bg-rose-600 border-2 border-white shadow-md absolute -translate-x-1/2 -translate-y-1/2 pointer-events-none"
                  style={{
                    left: `${50 + spin.x * 42}%`,
                    top: `${50 - spin.y * 42}%`,
                  }}
                />
              </div>

              <div className="mt-2.5 grid grid-cols-4 gap-1">
                {[
                  { label: 'Top', x: 0, y: 0.72 },
                  { label: 'Back', x: 0, y: -0.72 },
                  { label: 'Left', x: -0.72, y: 0 },
                  { label: 'Right', x: 0.72, y: 0 },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => {
                      soundEngine.uiClick();
                      setSpin({ x: preset.x, y: preset.y });
                      syncSpinDom(preset.x, preset.y);
                    }}
                    className="min-h-[44px] rounded-lg bg-slate-900/90 border border-slate-700 text-[10px] font-semibold text-slate-200 hover:border-amber-400 cursor-pointer"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              <div className="mt-1.5 text-center text-[10px] text-slate-300">
                {spin.y > 0.2
                  ? 'Follow (Topspin)'
                  : spin.y < -0.2
                  ? 'Draw (Backspin)'
                  : Math.abs(spin.x) > 0.2
                  ? spin.x < 0
                    ? 'Left English'
                    : 'Right English'
                  : 'Center Strike'}
              </div>
            </div>
          )}
        </div>

        {/* RIGHT EDGE: Vertical Fine-Tune Aim Wheel */}
        <div className="w-11 sm:w-14 shrink-0 flex flex-col items-center justify-between py-0.5 gap-1.5">
          <span ref={aimDegRef} className="font-mono-tabular text-[10px] font-bold text-amber-200">
            0°
          </span>
          <div
            ref={wheelElRef}
            className={`flex-1 w-full rounded-xl bg-gradient-to-b from-slate-900 via-slate-800 to-slate-900 border border-amber-400/35 flex flex-col items-center justify-between touch-none cursor-ns-resize overflow-hidden py-2 shadow-inner ${
              !isHumanTurn ? 'opacity-45 pointer-events-none' : ''
            }`}
            style={{ touchAction: 'none' }}
            title="Drag vertically for micro-precision aim"
          >
            <Crosshair className="w-3.5 h-3.5 text-amber-300 shrink-0 pointer-events-none" />
            <div className="flex-1 w-full px-2 overflow-hidden py-1.5 pointer-events-none">
              <div ref={wheelTicksRef} className="w-full h-full flex flex-col justify-between">
                {Array.from({ length: 14 }).map((_, i) => (
                  <div
                    key={i}
                    className={`rounded-full ${
                      i % 3 === 0 ? 'h-1 bg-amber-300/80' : 'h-0.5 bg-slate-400/60'
                    }`}
                  />
                ))}
              </div>
            </div>
            <span className="text-[9px] font-bold text-amber-200/80 tracking-tight pointer-events-none">
              AIM
            </span>
          </div>
        </div>
      </div>

      {/* 10 Luxury Signature Cue Sticks Armory Modal */}
      {showArmory && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-4">
          <div className="glass-panel rounded-2xl w-full max-w-2xl max-h-[88%] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-4 sm:px-5 py-3 border-b border-amber-400/15 shrink-0">
              <div>
                <h3 className="font-display text-base sm:text-lg font-bold text-amber-100">
                  Signature Cue Armory
                </h3>
                <p className="text-[11px] font-mono-tabular text-slate-400">
                  10 Luxury Cues · Balls Pocketed: {careerStats.ballsPocketed} · Wins: {careerStats.wins}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowArmory(false)}
                className="min-h-[44px] px-3 rounded-xl text-sm font-semibold text-slate-300 hover:text-white cursor-pointer"
              >
                Done
              </button>
            </div>
            <div className="p-3 sm:p-4 grid grid-cols-1 sm:grid-cols-2 gap-2.5 overflow-y-auto custom-scroll">
              {CUE_ARMORY.map((cue) => {
                const unlocked = isCueUnlocked(cue, careerStats);
                const active = cue.id === selectedCue.id;
                const previewSrc = getCuePreviewDataUrl(cue);
                return (
                  <button
                    key={cue.id}
                    type="button"
                    disabled={!unlocked}
                    onClick={() => {
                      if (!unlocked) return;
                      soundEngine.uiClick();
                      setSelectedCue(cue);
                      saveEquippedCueId(cue.id);
                      syncProfileUnlocks();
                      setShowArmory(false);
                    }}
                    className={`w-full text-left rounded-xl p-3 border transition ${
                      !unlocked
                        ? 'bg-slate-950/65 border-slate-800/70 opacity-65 cursor-not-allowed'
                        : active
                        ? 'bg-amber-500/15 border-amber-400/75 shadow-[0_0_18px_rgba(251,191,36,0.18)] cursor-pointer'
                        : 'bg-slate-900/75 border-slate-800 hover:border-slate-600 cursor-pointer'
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
                        <span className="text-xs font-semibold text-slate-400 flex items-center gap-1 shrink-0">
                          <Lock className="w-3.5 h-3.5" />
                          <span>Locked</span>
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
      {match.winner !== null && (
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
    </div>
  );

  return (
    <GameShell
      title="8-Ball Pool"
      config={config}
      statusBanner={match.lastMessage}
      onExit={onExit}
      onRestart={handleRestart}
      headerRightExtra={
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => {
              soundEngine.uiClick();
              setFeltTheme((t) => (t === 'emerald' ? 'tournamentBlue' : 'emerald'));
            }}
            aria-label="Toggle Felt Color"
            className="min-h-[44px] px-2.5 rounded-xl text-xs font-medium text-slate-200 hover:bg-white/5 flex items-center gap-1 cursor-pointer"
          >
            <Palette className="w-4 h-4 text-emerald-300" />
            <span className="hidden sm:inline">Felt</span>
          </button>
          <button
            type="button"
            onClick={() => {
              soundEngine.uiClick();
              setShowArmory(true);
            }}
            className="min-h-[44px] px-2.5 rounded-xl text-xs font-medium text-amber-200 hover:bg-white/5 flex items-center gap-1 cursor-pointer"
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
