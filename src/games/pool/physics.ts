import { PoolBall, ShotRecord, SpinOffset } from './types';

// Logical table dimensions (2:1 regulation proportions)
export const TABLE_W = 1000;
export const TABLE_H = 500;
export const BALL_R = 14.5;
export const POCKET_R = 26;
export const CORNER_POCKET_R = 28;

export interface PocketPos {
  id: number;
  x: number;
  y: number;
  r: number;
}

export const POCKETS: PocketPos[] = [
  { id: 0, x: 14, y: 14, r: CORNER_POCKET_R },
  { id: 1, x: TABLE_W / 2, y: 8, r: POCKET_R },
  { id: 2, x: TABLE_W - 14, y: 14, r: CORNER_POCKET_R },
  { id: 3, x: 14, y: TABLE_H - 14, r: CORNER_POCKET_R },
  { id: 4, x: TABLE_W / 2, y: TABLE_H - 8, r: POCKET_R },
  { id: 5, x: TABLE_W - 14, y: TABLE_H - 14, r: CORNER_POCKET_R },
];

export const BALL_COLORS: Record<number, string> = {
  0: '#F8FAFC',
  1: '#EAB308', // Yellow
  2: '#2563EB', // Blue
  3: '#DC2626', // Red
  4: '#7C3AED', // Purple
  5: '#EA580C', // Orange
  6: '#16A34A', // Green
  7: '#881337', // Maroon
  8: '#111827', // 8-Ball
  9: '#EAB308',
  10: '#2563EB',
  11: '#DC2626',
  12: '#7C3AED',
  13: '#EA580C',
  14: '#16A34A',
  15: '#881337',
};

export function createInitialRack(): PoolBall[] {
  const balls: PoolBall[] = [
    {
      id: 0,
      x: 260,
      y: TABLE_H / 2,
      vx: 0,
      vy: 0,
      pocketed: false,
      spinAngle: 0,
      rollHeading: 0,
    },
  ];

  // Standard 8-ball triangle rack: apex at x = 730, y = 250
  // Row 5 corners must have one solid and one stripe, 8-ball at center (row 3 middle)
  const order = [
    1,
    9, 2,
    3, 8, 10,
    11, 4, 12, 5,
    6, 13, 7, 14, 15,
  ];
  const apexX = 730;
  const apexY = TABLE_H / 2;
  const dx = BALL_R * Math.sqrt(3) + 0.6;
  const dy = BALL_R * 2 + 0.6;

  let idx = 0;
  for (let row = 0; row < 5; row++) {
    for (let col = 0; col <= row; col++) {
      const id = order[idx++];
      const x = apexX + row * dx;
      const y = apexY - (row * dy) / 2 + col * dy;
      balls.push({
        id,
        x,
        y,
        vx: 0,
        vy: 0,
        pocketed: false,
        spinAngle: ((id * 1.13) % (Math.PI * 2)),
        rollHeading: ((id * 0.77) % (Math.PI * 2)),
      });
    }
  }

  return balls;
}

export interface PhysicsStepCallbacks {
  onBallCollision?: (impactSpeed: number) => void;
  onPocket?: (ball: PoolBall, pocket: PocketPos) => void;
  onRailHit?: (impactSpeed: number) => void;
}

export interface ActiveSpinState {
  follow: number; // +topspin, -backspin
  english: number; // left/right side spin
  appliedAfterFirstHit: boolean;
}

export function stepPhysics(
  balls: PoolBall[],
  dt: number,
  shotRecord: ShotRecord,
  activeSpin: ActiveSpinState,
  callbacks?: PhysicsStepCallbacks
): boolean {
  const substeps = 6;
  const subDt = dt / substeps;
  const frictionPerSec = 0.985; // rolling damping per 1/60 frame
  const frameDamping = Math.pow(frictionPerSec, subDt * 60);

  let anyMoving = false;

  for (let s = 0; s < substeps; s++) {
    // 1. Advance positions, rolling heading, and apply friction
    for (const b of balls) {
      if (b.pocketed) continue;
      b.x += b.vx * subDt;
      b.y += b.vy * subDt;

      const speed = Math.hypot(b.vx, b.vy);
      if (speed > 2) {
        b.spinAngle += (speed * subDt) / BALL_R;
        b.rollHeading = Math.atan2(b.vy, b.vx);
      }

      // Exponential-like cloth friction + linear rolling stop
      b.vx *= frameDamping;
      b.vy *= frameDamping;
      if (speed < 12) {
        const drop = 1 - Math.min(1, subDt * 4.5);
        b.vx *= drop;
        b.vy *= drop;
      }
      if (Math.hypot(b.vx, b.vy) < 4.5) {
        b.vx = 0;
        b.vy = 0;
      } else {
        anyMoving = true;
      }
    }

    // 2. Pocket capture check (with slight pocket mouth funnel pull)
    for (const b of balls) {
      if (b.pocketed) continue;
      for (const p of POCKETS) {
        const dx = p.x - b.x;
        const dy = p.y - b.y;
        const dist = Math.hypot(dx, dy);
        if (dist < p.r) {
          b.pocketed = true;
          b.vx = 0;
          b.vy = 0;
          if (b.id === 0) {
            shotRecord.cuePocketed = true;
          } else if (!shotRecord.pocketedBallIds.includes(b.id)) {
            shotRecord.pocketedBallIds.push(b.id);
          }
          callbacks?.onPocket?.(b, p);
          break;
        } else if (dist < p.r + 9) {
          // Subtle lip gravity
          const nx = dx / dist;
          const ny = dy / dist;
          b.vx += nx * 160 * subDt;
          b.vy += ny * 160 * subDt;
        }
      }
    }

    // 3. Cushion reflections (ignore pocket corner mouths so balls enter pockets cleanly)
    const minX = BALL_R + 12;
    const maxX = TABLE_W - BALL_R - 12;
    const minY = BALL_R + 12;
    const maxY = TABLE_H - BALL_R - 12;

    const nearPocketMouth = (x: number, y: number): boolean => {
      for (const p of POCKETS) {
        if (Math.hypot(x - p.x, y - p.y) < p.r + 6) return true;
      }
      return false;
    };

    for (const b of balls) {
      if (b.pocketed) continue;
      let hitRail = false;
      let impact = 0;

      if (b.x < minX && !nearPocketMouth(b.x, b.y)) {
        b.x = minX;
        impact = Math.abs(b.vx);
        b.vx = Math.abs(b.vx) * 0.82;
        if (b.id === 0 && Math.abs(activeSpin.english) > 0.05) {
          b.vy += activeSpin.english * impact * 0.18;
        }
        hitRail = true;
      } else if (b.x > maxX && !nearPocketMouth(b.x, b.y)) {
        b.x = maxX;
        impact = Math.abs(b.vx);
        b.vx = -Math.abs(b.vx) * 0.82;
        if (b.id === 0 && Math.abs(activeSpin.english) > 0.05) {
          b.vy -= activeSpin.english * impact * 0.18;
        }
        hitRail = true;
      }

      if (b.y < minY && !nearPocketMouth(b.x, b.y)) {
        b.y = minY;
        impact = Math.abs(b.vy);
        b.vy = Math.abs(b.vy) * 0.82;
        if (b.id === 0 && Math.abs(activeSpin.english) > 0.05) {
          b.vx -= activeSpin.english * impact * 0.18;
        }
        hitRail = true;
      } else if (b.y > maxY && !nearPocketMouth(b.x, b.y)) {
        b.y = maxY;
        impact = Math.abs(b.vy);
        b.vy = -Math.abs(b.vy) * 0.82;
        if (b.id === 0 && Math.abs(activeSpin.english) > 0.05) {
          b.vx += activeSpin.english * impact * 0.18;
        }
        hitRail = true;
      }

      if (hitRail) {
        if (shotRecord.firstHitBallId !== null) {
          shotRecord.railTouchedAfterHit = true;
        }
        if (impact > 40) {
          callbacks?.onRailHit?.(impact);
        }
      }
    }

    // 4. Elastic ball-to-ball collisions
    for (let i = 0; i < balls.length; i++) {
      const a = balls[i];
      if (a.pocketed) continue;
      for (let j = i + 1; j < balls.length; j++) {
        const b = balls[j];
        if (b.pocketed) continue;

        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.hypot(dx, dy);
        const minDist = BALL_R * 2;

        if (dist > 0 && dist < minDist) {
          const nx = dx / dist;
          const ny = dy / dist;

          // Separate overlap
          const overlap = (minDist - dist) * 0.505;
          a.x -= nx * overlap;
          a.y -= ny * overlap;
          b.x += nx * overlap;
          b.y += ny * overlap;

          // Record first object ball hit by cue ball
          if ((a.id === 0 || b.id === 0) && shotRecord.firstHitBallId === null) {
            shotRecord.firstHitBallId = a.id === 0 ? b.id : a.id;
          }

          const rvx = b.vx - a.vx;
          const rvy = b.vy - a.vy;
          const velAlongNormal = rvx * nx + rvy * ny;

          if (velAlongNormal < 0) {
            const restitution = 0.94;
            const impulse = -(1 + restitution) * velAlongNormal * 0.5;
            a.vx -= impulse * nx;
            a.vy -= impulse * ny;
            b.vx += impulse * nx;
            b.vy += impulse * ny;

            // Apply follow (topspin) or draw (backspin) on cue ball's first impact
            if ((a.id === 0 || b.id === 0) && !activeSpin.appliedAfterFirstHit) {
              activeSpin.appliedAfterFirstHit = true;
              const cue = a.id === 0 ? a : b;
              const obj = a.id === 0 ? b : a;
              const dirX = a.id === 0 ? nx : -nx;
              const dirY = a.id === 0 ? ny : -ny;
              const transfer = Math.abs(velAlongNormal);
              // Topspin pushes cue ball forward along impact normal; backspin pulls it backward
              cue.vx += dirX * activeSpin.follow * transfer * 0.5;
              cue.vy += dirY * activeSpin.follow * transfer * 0.5;
              // Slight throw from English
              const perpX = -dirY;
              const perpY = dirX;
              obj.vx += perpX * activeSpin.english * transfer * 0.065;
              obj.vy += perpY * activeSpin.english * transfer * 0.065;
            }

            const impactSpeed = Math.abs(velAlongNormal);
            if (impactSpeed > 25) {
              callbacks?.onBallCollision?.(impactSpeed);
            }
          }
        }
      }
    }
  }

  return anyMoving;
}

export interface AimPreview {
  cueEndX: number;
  cueEndY: number;
  targetBallId: number | null;
  ghostX: number;
  ghostY: number;
  objectEndX: number;
  objectEndY: number;
  cueDeflectX: number;
  cueDeflectY: number;
  railBounceEndX?: number;
  railBounceEndY?: number;
  pocketLockedId: number | null;
}

export function computeAimPreview(
  balls: PoolBall[],
  angle: number,
  aimScale: number,
  spin: SpinOffset
): AimPreview | null {
  const cue = balls.find((b) => b.id === 0 && !b.pocketed);
  if (!cue) return null;

  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const maxDist = 560 * aimScale;

  let bestT = maxDist;
  let hitBall: PoolBall | null = null;
  let hitWallAxis: 'x' | 'y' | null = null;

  // Ray vs wall bounds
  const minX = BALL_R + 12;
  const maxX = TABLE_W - BALL_R - 12;
  const minY = BALL_R + 12;
  const maxY = TABLE_H - BALL_R - 12;

  if (dx > 0.0001) {
    const t = (maxX - cue.x) / dx;
    if (t < bestT) {
      bestT = t;
      hitWallAxis = 'x';
    }
  }
  if (dx < -0.0001) {
    const t = (minX - cue.x) / dx;
    if (t < bestT) {
      bestT = t;
      hitWallAxis = 'x';
    }
  }
  if (dy > 0.0001) {
    const t = (maxY - cue.y) / dy;
    if (t < bestT) {
      bestT = t;
      hitWallAxis = 'y';
    }
  }
  if (dy < -0.0001) {
    const t = (minY - cue.y) / dy;
    if (t < bestT) {
      bestT = t;
      hitWallAxis = 'y';
    }
  }

  // Ray vs sphere (radius 2 * BALL_R)
  const combinedR = BALL_R * 2;
  for (const b of balls) {
    if (b.id === 0 || b.pocketed) continue;
    const ocX = cue.x - b.x;
    const ocY = cue.y - b.y;
    const proj = ocX * dx + ocY * dy;
    const c = ocX * ocX + ocY * ocY - combinedR * combinedR;
    const disc = proj * proj - c;
    if (disc >= 0) {
      const t = -proj - Math.sqrt(disc);
      if (t > 0 && t < bestT) {
        bestT = t;
        hitBall = b;
        hitWallAxis = null;
      }
    }
  }

  const ghostX = cue.x + dx * bestT;
  const ghostY = cue.y + dy * bestT;

  if (!hitBall) {
    let railBounceEndX: number | undefined;
    let railBounceEndY: number | undefined;
    if (hitWallAxis && aimScale >= 1.75) {
      const reflX = hitWallAxis === 'x' ? -dx : dx;
      const reflY = hitWallAxis === 'y' ? -dy : dy;
      const bounceLen = Math.min(280, (aimScale - 1.35) * 185);
      railBounceEndX = ghostX + reflX * bounceLen;
      railBounceEndY = ghostY + reflY * bounceLen;
    }
    return {
      cueEndX: ghostX,
      cueEndY: ghostY,
      targetBallId: null,
      ghostX,
      ghostY,
      objectEndX: ghostX,
      objectEndY: ghostY,
      cueDeflectX: ghostX,
      cueDeflectY: ghostY,
      railBounceEndX,
      railBounceEndY,
      pocketLockedId: null,
    };
  }

  const nx = (hitBall.x - ghostX) / combinedR;
  const ny = (hitBall.y - ghostY) / combinedR;
  const objLen = 135 * aimScale;

  // Deterministic pocket alignment check along object ball trajectory (nx, ny)
  let pocketLockedId: number | null = null;
  let clampedObjLen = objLen;
  for (const p of POCKETS) {
    const px = p.x - hitBall.x;
    const py = p.y - hitBall.y;
    const along = px * nx + py * ny;
    if (along > 0 && along <= objLen + p.r) {
      const perp = Math.abs(px * ny - py * nx);
      if (perp <= p.r * 0.78) {
        pocketLockedId = p.id;
        clampedObjLen = Math.min(objLen, along);
        break;
      }
    }
  }

  // Tangent cue deflection adjusted accurately by topspin/backspin
  const dot = dx * nx + dy * ny;
  let defX = dx - dot * nx + nx * spin.y * 0.4;
  let defY = dy - dot * ny + ny * spin.y * 0.4;
  const defMag = Math.hypot(defX, defY) || 1;
  defX /= defMag;
  defY /= defMag;

  return {
    cueEndX: ghostX,
    cueEndY: ghostY,
    targetBallId: hitBall.id,
    ghostX,
    ghostY,
    objectEndX: hitBall.x + nx * clampedObjLen,
    objectEndY: hitBall.y + ny * clampedObjLen,
    cueDeflectX: ghostX + defX * 76 * aimScale,
    cueDeflectY: ghostY + defY * 76 * aimScale,
    pocketLockedId,
  };
}

export function isValidCuePlacement(balls: PoolBall[], x: number, y: number): boolean {
  const minX = BALL_R + 14;
  const maxX = TABLE_W - BALL_R - 14;
  const minY = BALL_R + 14;
  const maxY = TABLE_H - BALL_R - 14;
  if (x < minX || x > maxX || y < minY || y > maxY) return false;
  for (const b of balls) {
    if (b.id === 0 || b.pocketed) continue;
    if (Math.hypot(b.x - x, b.y - y) < BALL_R * 2 + 1.5) return false;
  }
  return true;
}
