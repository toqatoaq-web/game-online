import { PlacedDomino } from './engine';

export interface PositionedDomino {
  placed: PlacedDomino;
  index: number;
  cx: number;
  cy: number;
  rotationDeg: number; // 0 = left->right, 90 = top->bottom, 180 = right->left
  w: number;
  h: number;
}

export interface SnakeLayoutResult {
  tiles: PositionedDomino[];
  leftAnchor: { x: number; y: number };
  rightAnchor: { x: number; y: number };
  tileW: number;
  tileH: number;
}

type MoveDir = 'right' | 'down' | 'left';

/**
 * Computes a 90-degree corner-wrapping domino snake layout that keeps all
 * dominoes and open-end anchors strictly within the viewport container.
 */
export function computeSnakeLayout(
  chain: PlacedDomino[],
  boxW: number,
  boxH: number
): SnakeLayoutResult {
  const safeChain = Array.isArray(chain) ? chain.filter(Boolean) : [];
  const safeW = Math.max(260, boxW);
  const safeH = Math.max(170, boxH);

  const baseW = Math.min(56, Math.max(36, Math.floor(safeW / 9)));
  const baseH = Math.round(baseW * 0.52);
  const gap = 3;

  if (safeChain.length === 0) {
    return {
      tiles: [],
      leftAnchor: { x: safeW / 2, y: safeH / 2 },
      rightAnchor: { x: safeW / 2, y: safeH / 2 },
      tileW: baseW,
      tileH: baseH,
    };
  }

  // Simulate chain geometry in local units starting at (0, 0) moving right,
  // turning 90 degrees downward whenever approaching horizontal margin.
  const usableHalfW = Math.max(115, (safeW - 56) / 2);
  const raw: {
    placed: PlacedDomino;
    index: number;
    cx: number;
    cy: number;
    rotationDeg: number;
    spanX: number;
    spanY: number;
    dir: MoveDir;
  }[] = [];

  let dir: MoveDir = 'right';
  let nextRowDir: 'left' | 'right' = 'left';
  let justTurnedCorner = false;

  const spanFor = (placed: PlacedDomino, d: MoveDir): { sx: number; sy: number; rot: number } => {
    if (d === 'down') {
      // Corner connector always oriented vertically top->bottom
      return { sx: baseH, sy: baseW, rot: 90 };
    }
    if (placed.isDouble) {
      // Doubles stand perpendicular to horizontal travel
      return { sx: baseH, sy: baseW, rot: 90 };
    }
    return { sx: baseW, sy: baseH, rot: d === 'right' ? 0 : 180 };
  };

  for (let i = 0; i < safeChain.length; i++) {
    const placed = safeChain[i];

    if (i === 0) {
      const sp = spanFor(placed, 'right');
      raw.push({
        placed,
        index: 0,
        cx: 0,
        cy: 0,
        rotationDeg: sp.rot,
        spanX: sp.sx,
        spanY: sp.sy,
        dir: 'right',
      });
      continue;
    }

    const prev = raw[i - 1];

    if (dir === 'right') {
      const candidate = spanFor(placed, 'right');
      const candCx = prev.cx + prev.spanX / 2 + gap + candidate.sx / 2;
      if (candCx + candidate.sx / 2 > usableHalfW && !justTurnedCorner) {
        // Turn 90 degrees downward around the right corner
        const corner = spanFor(placed, 'down');
        const cornerCx = prev.cx + prev.spanX / 2 - corner.sx / 2;
        const cornerCy = prev.cy + prev.spanY / 2 + gap + corner.sy / 2;
        raw.push({
          placed,
          index: i,
          cx: cornerCx,
          cy: cornerCy,
          rotationDeg: corner.rot,
          spanX: corner.sx,
          spanY: corner.sy,
          dir: 'down',
        });
        dir = 'down';
        nextRowDir = 'left';
        justTurnedCorner = true;
      } else {
        raw.push({
          placed,
          index: i,
          cx: candCx,
          cy: prev.cy,
          rotationDeg: candidate.rot,
          spanX: candidate.sx,
          spanY: candidate.sy,
          dir: 'right',
        });
        justTurnedCorner = false;
      }
    } else if (dir === 'left') {
      const candidate = spanFor(placed, 'left');
      const candCx = prev.cx - prev.spanX / 2 - gap - candidate.sx / 2;
      if (candCx - candidate.sx / 2 < -usableHalfW && !justTurnedCorner) {
        // Turn 90 degrees downward around the left corner
        const corner = spanFor(placed, 'down');
        const cornerCx = prev.cx - prev.spanX / 2 + corner.sx / 2;
        const cornerCy = prev.cy + prev.spanY / 2 + gap + corner.sy / 2;
        raw.push({
          placed,
          index: i,
          cx: cornerCx,
          cy: cornerCy,
          rotationDeg: corner.rot,
          spanX: corner.sx,
          spanY: corner.sy,
          dir: 'down',
        });
        dir = 'down';
        nextRowDir = 'right';
        justTurnedCorner = true;
      } else {
        raw.push({
          placed,
          index: i,
          cx: candCx,
          cy: prev.cy,
          rotationDeg: candidate.rot,
          spanX: candidate.sx,
          spanY: candidate.sy,
          dir: 'left',
        });
        justTurnedCorner = false;
      }
    } else {
      // Previous tile was a 90-degree downward corner tile; turn 90 degrees into nextRowDir
      const next = spanFor(placed, nextRowDir);
      const cx =
        nextRowDir === 'left'
          ? prev.cx - prev.spanX / 2 - gap - next.sx / 2
          : prev.cx + prev.spanX / 2 + gap + next.sx / 2;
      const cy = prev.cy + prev.spanY / 2 - next.sy / 2;
      raw.push({
        placed,
        index: i,
        cx,
        cy,
        rotationDeg: next.rot,
        spanX: next.sx,
        spanY: next.sy,
        dir: nextRowDir,
      });
      dir = nextRowDir;
      justTurnedCorner = false;
    }
  }

  // Compute bounding box of all tiles + anchors
  const first = raw[0];
  const last = raw[raw.length - 1];
  const rawLeftAnchor = {
    x: first.cx - first.spanX / 2 - gap - 22,
    y: first.cy,
  };
  const rawRightAnchor =
    last.dir === 'right'
      ? { x: last.cx + last.spanX / 2 + gap + 22, y: last.cy }
      : last.dir === 'left'
      ? { x: last.cx - last.spanX / 2 - gap - 22, y: last.cy }
      : { x: last.cx, y: last.cy + last.spanY / 2 + gap + 22 };

  let minX = Math.min(rawLeftAnchor.x - 16, rawRightAnchor.x - 16);
  let maxX = Math.max(rawLeftAnchor.x + 16, rawRightAnchor.x + 16);
  let minY = Math.min(rawLeftAnchor.y - 16, rawRightAnchor.y - 16);
  let maxY = Math.max(rawLeftAnchor.y + 16, rawRightAnchor.y + 16);

  for (const t of raw) {
    minX = Math.min(minX, t.cx - t.spanX / 2);
    maxX = Math.max(maxX, t.cx + t.spanX / 2);
    minY = Math.min(minY, t.cy - t.spanY / 2);
    maxY = Math.max(maxY, t.cy + t.spanY / 2);
  }

  const totalW = Math.max(1, maxX - minX);
  const totalH = Math.max(1, maxY - minY);
  const fitScale = Math.min(1, (safeW - 24) / totalW, (safeH - 24) / totalH);

  const midX = (minX + maxX) / 2;
  const midY = (minY + maxY) / 2;
  const toScreenX = (x: number) => safeW / 2 + (x - midX) * fitScale;
  const toScreenY = (y: number) => safeH / 2 + (y - midY) * fitScale;

  const tileW = Math.max(24, Math.round(baseW * fitScale));
  const tileH = Math.max(13, Math.round(baseH * fitScale));

  const tiles: PositionedDomino[] = raw.map((t) => ({
    placed: t.placed,
    index: t.index,
    cx: toScreenX(t.cx),
    cy: toScreenY(t.cy),
    rotationDeg: t.rotationDeg,
    w: tileW,
    h: tileH,
  }));

  return {
    tiles,
    leftAnchor: {
      x: Math.min(safeW - 28, Math.max(28, toScreenX(rawLeftAnchor.x))),
      y: Math.min(safeH - 28, Math.max(28, toScreenY(rawLeftAnchor.y))),
    },
    rightAnchor: {
      x: Math.min(safeW - 28, Math.max(28, toScreenX(rawRightAnchor.x))),
      y: Math.min(safeH - 28, Math.max(28, toScreenY(rawRightAnchor.y))),
    },
    tileW,
    tileH,
  };
}
