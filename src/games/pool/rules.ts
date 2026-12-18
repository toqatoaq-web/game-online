import { POCKETS, BALL_R, TABLE_W, TABLE_H } from './physics';
import { BallGroup, PoolBall, PoolMatchState, ShotRecord } from './types';

export function getBallGroup(ballId: number): BallGroup {
  if (ballId >= 1 && ballId <= 7) return 'solids';
  if (ballId >= 9 && ballId <= 15) return 'stripes';
  return null;
}

export function remainingInGroup(balls: PoolBall[], group: BallGroup): number {
  if (!group) return 7;
  return balls.filter((b) => !b.pocketed && getBallGroup(b.id) === group).length;
}

export function evaluateShot(
  prev: PoolMatchState,
  ballsAfter: PoolBall[],
  shot: ShotRecord,
  playerNames: string[]
): PoolMatchState {
  const p = prev.currentPlayer;
  const opp: 0 | 1 = p === 0 ? 1 : 0;
  const pName = playerNames[p] || `Player ${p + 1}`;
  const oppName = playerNames[opp] || `Player ${opp + 1}`;

  const nextBalls = ballsAfter.map((b) => ({ ...b }));
  const pocketed8 = shot.pocketedBallIds.includes(8);
  const safePrevGroups: [BallGroup, BallGroup] = Array.isArray(prev.playerGroups)
    ? [prev.playerGroups[0] ?? null, prev.playerGroups[1] ?? null]
    : [null, null];
  const myGroup: BallGroup = safePrevGroups[p] ?? null;
  const oppRemainingBefore = remainingInGroup(prev.balls, myGroup);
  const onEightBall = (myGroup === 'solids' || myGroup === 'stripes') && oppRemainingBefore === 0;

  // 1. Check 8-ball pocketed
  if (pocketed8) {
    if (prev.isBreakShot) {
      // WPA rule: pocketing 8-ball on break without foul = win (or re-rack on scratch)
      if (shot.cuePocketed) {
        return {
          ...prev,
          balls: nextBalls,
          winner: opp,
          winReason: `${pName} scratched while pocketing the 8-Ball on the break!`,
          lastMessage: `${oppName} wins!`,
          turnId: prev.turnId + 1,
        };
      }
      return {
        ...prev,
        balls: nextBalls,
        winner: p,
        winReason: `${pName} sank the 8-Ball cleanly on the break!`,
        lastMessage: `${pName} wins!`,
        turnId: prev.turnId + 1,
      };
    }

    if (!onEightBall) {
      return {
        ...prev,
        balls: nextBalls,
        winner: opp,
        winReason: `${pName} pocketed the 8-Ball early!`,
        lastMessage: `${oppName} wins!`,
        turnId: prev.turnId + 1,
      };
    }

    if (shot.cuePocketed) {
      return {
        ...prev,
        balls: nextBalls,
        winner: opp,
        winReason: `${pName} scratched on the 8-Ball!`,
        lastMessage: `${oppName} wins!`,
        turnId: prev.turnId + 1,
      };
    }

    return {
      ...prev,
      balls: nextBalls,
      winner: p,
      winReason: `${pName} cleared their group and sank the 8-Ball!`,
      lastMessage: `${pName} wins the rack!`,
      turnId: prev.turnId + 1,
    };
  }

  // 2. Foul detection
  let foulReason: string | null = null;
  if (shot.cuePocketed) {
    foulReason = 'Scratch — Cue ball pocketed!';
  } else if (shot.firstHitBallId === null || shot.firstHitBallId === undefined) {
    foulReason = 'Foul — Cue ball hit no object balls.';
  } else {
    const firstGroup = getBallGroup(shot.firstHitBallId);
    if (onEightBall) {
      if (shot.firstHitBallId !== 8) {
        foulReason = 'Foul — Must strike the 8-Ball first.';
      }
    } else if (myGroup === 'solids' || myGroup === 'stripes') {
      if (firstGroup !== myGroup) {
        foulReason = `Foul — Must strike ${myGroup} first.`;
      }
    } else if (shot.firstHitBallId === 8 && !prev.isBreakShot) {
      foulReason = 'Foul — Cannot strike the 8-Ball first on an open table.';
    }

    if (!foulReason && shot.pocketedBallIds.length === 0 && !shot.railTouchedAfterHit) {
      foulReason = 'Foul — No rail contacted after impact.';
    }
  }

  // Respawn cue ball cleanly if scratched
  if (shot.cuePocketed) {
    const cue = nextBalls.find((b) => b.id === 0);
    if (cue) {
      cue.pocketed = false;
      cue.x = 260;
      cue.y = TABLE_H / 2;
      cue.vx = 0;
      cue.vy = 0;
    }
  }

  if (foulReason) {
    return {
      ...prev,
      balls: nextBalls,
      currentPlayer: opp,
      isBreakShot: false,
      ballInHand: true,
      foulReason,
      lastMessage: `${foulReason} ${oppName} has Ball-in-Hand.`,
      turnId: prev.turnId + 1,
    };
  }

  // 3. Assign groups if table is open and NOT the break shot
  let nextGroups: [BallGroup, BallGroup] = [...safePrevGroups];
  if (!prev.isBreakShot && myGroup === null && shot.pocketedBallIds.length > 0) {
    const firstPocketedGroup = getBallGroup(shot.pocketedBallIds[0]);
    if (firstPocketedGroup) {
      nextGroups[p] = firstPocketedGroup;
      nextGroups[opp] = firstPocketedGroup === 'solids' ? 'stripes' : 'solids';
    }
  }

  // 4. Determine if active player continues turn
  const activeGroupAfter: BallGroup = nextGroups[p] ?? null;
  let pocketedOwnBall = false;
  if (shot.pocketedBallIds.length > 0) {
    if (prev.isBreakShot || activeGroupAfter === null) {
      pocketedOwnBall = true;
    } else {
      pocketedOwnBall = shot.pocketedBallIds.some((id) => getBallGroup(id) === activeGroupAfter);
    }
  }

  const nextPlayer: 0 | 1 = pocketedOwnBall ? p : opp;
  const nextName = playerNames[nextPlayer] || `Player ${nextPlayer + 1}`;
  const groupNote =
    nextGroups[p] && !safePrevGroups[p]
      ? ` ${pName} is ${nextGroups[p].toUpperCase()}!`
      : '';

  return {
    ...prev,
    balls: nextBalls,
    currentPlayer: nextPlayer,
    playerGroups: nextGroups,
    isBreakShot: false,
    ballInHand: false,
    foulReason: null,
    lastMessage: pocketedOwnBall
      ? `${pName} pocketed a ball!${groupNote} Continue shooting.`
      : `Turn passes to ${nextName}.`,
    turnId: prev.turnId + 1,
  };
}

// Smart AI Shot Calculator
export function computeAIShot(
  state: PoolMatchState,
  difficulty: 'easy' | 'medium' | 'hard'
): { angle: number; power: number; placeCue?: { x: number; y: number } } {
  const cue = state.balls.find((b) => b.id === 0)!;
  const myGroup: BallGroup = (Array.isArray(state.playerGroups) ? state.playerGroups[state.currentPlayer] : null) ?? null;

  if (state.isBreakShot) {
    return { angle: (Math.random() - 0.5) * 0.04, power: 0.96 };
  }

  const legalTargets = state.balls.filter((b) => {
    if (b.pocketed || b.id === 0) return false;
    if (myGroup === null) return b.id !== 8;
    const rem = remainingInGroup(state.balls, myGroup);
    if (rem === 0) return b.id === 8;
    return getBallGroup(b.id) === myGroup;
  });

  if (legalTargets.length === 0) {
    return { angle: 0, power: 0.6 };
  }

  let bestScore = -Infinity;
  let bestAngle = 0;
  let bestPower = 0.68;

  for (const target of legalTargets) {
    for (const pocket of POCKETS) {
      const tpX = pocket.x - target.x;
      const tpY = pocket.y - target.y;
      const tpDist = Math.hypot(tpX, tpY);
      if (tpDist < 1) continue;
      const uX = tpX / tpDist;
      const uY = tpY / tpDist;

      // Ghost ball position behind target
      const ghostX = target.x - uX * (BALL_R * 2);
      const ghostY = target.y - uY * (BALL_R * 2);
      if (ghostX < 25 || ghostX > TABLE_W - 25 || ghostY < 25 || ghostY > TABLE_H - 25) {
        continue;
      }

      const cgX = ghostX - cue.x;
      const cgY = ghostY - cue.y;
      const cgDist = Math.hypot(cgX, cgY);
      if (cgDist < 1) continue;
      const cX = cgX / cgDist;
      const cY = cgY / cgDist;

      const cutAlignment = cX * uX + cY * uY; // 1 = dead straight, <=0 impossible cut
      if (cutAlignment <= 0.18) continue;

      // Check path obstructions
      let blocked = false;
      for (const other of state.balls) {
        if (other.pocketed || other.id === 0 || other.id === target.id) continue;
        // Distance from other ball to cue->ghost segment
        const proj = (other.x - cue.x) * cX + (other.y - cue.y) * cY;
        if (proj > 0 && proj < cgDist) {
          const perp = Math.abs((other.x - cue.x) * cY - (other.y - cue.y) * cX);
          if (perp < BALL_R * 2.05) {
            blocked = true;
            break;
          }
        }
      }

      const score =
        cutAlignment * 120 -
        (cgDist + tpDist) * 0.08 -
        (blocked ? 200 : 0);

      if (score > bestScore) {
        bestScore = score;
        bestAngle = Math.atan2(cgY, cgX);
        bestPower = Math.min(0.92, Math.max(0.45, (cgDist + tpDist) / 920));
      }
    }
  }

  // Fallback direct hit if no clean pocket line
  if (bestScore < -100) {
    const t = legalTargets[0];
    bestAngle = Math.atan2(t.y - cue.y, t.x - cue.x);
    bestPower = 0.65;
  }

  // Apply difficulty error margin
  const jitter =
    difficulty === 'easy' ? 0.14 : difficulty === 'medium' ? 0.045 : 0.012;
  const finalAngle = bestAngle + (Math.random() - 0.5) * jitter;

  let placeCue: { x: number; y: number } | undefined;
  if (state.ballInHand) {
    const t = legalTargets[0];
    const tryX = Math.max(80, Math.min(TABLE_W - 80, t.x - 140));
    const tryY = Math.max(60, Math.min(TABLE_H - 60, t.y));
    const clear = state.balls.every(
      (b) => b.id === 0 || b.pocketed || Math.hypot(b.x - tryX, b.y - tryY) > BALL_R * 2.5
    );
    placeCue = clear ? { x: tryX, y: tryY } : { x: 240, y: TABLE_H / 2 };
  }

  return { angle: finalAngle, power: bestPower, placeCue };
}
