import { CueStickSpec, PoolCareerStats } from './types';

export const CUE_ARMORY: CueStickSpec[] = [
  {
    id: 'royal-monarch',
    name: 'Royal Monarch',
    subtitle: 'Balanced Pro Stats',
    powerMultiplier: 0.98,
    aimLength: 1.38,
    spinControl: 0.94,
    shotTimerSec: 34,
    shaftColor: '#EBD3AA',
    buttColor: '#16285A',
    wrapColor: '#0F1A3A',
    accentColor: '#E5C158',
    isCarbonShaft: false,
    unlockRequirementText: 'Unlocked by default',
    requiredBalls: 0,
    requiredWins: 0,
  },
  {
    id: 'dragons-breath',
    name: "Dragon's Breath",
    subtitle: 'Max Force',
    powerMultiplier: 1.18,
    aimLength: 1.48,
    spinControl: 0.98,
    shotTimerSec: 34,
    shaftColor: '#EAD0A6',
    buttColor: '#110D10',
    wrapColor: '#7C1611',
    accentColor: '#F97316',
    isCarbonShaft: false,
    unlockRequirementText: 'Pocket 4 balls or win 1 match',
    requiredBalls: 4,
    requiredWins: 1,
  },
  {
    id: 'cyber-phantom',
    name: 'Cyber Phantom',
    subtitle: 'Max Aim Guideline & Spin',
    powerMultiplier: 1.06,
    aimLength: 2.32,
    spinControl: 1.36,
    shotTimerSec: 38,
    shaftColor: '#181E29',
    buttColor: '#0B1018',
    wrapColor: '#070B12',
    accentColor: '#22D3EE',
    isCarbonShaft: true,
    unlockRequirementText: 'Pocket 8 balls or win 1 match',
    requiredBalls: 8,
    requiredWins: 1,
  },
  {
    id: 'golden-pharaoh',
    name: 'Golden Pharaoh',
    subtitle: 'High All-Rounder',
    powerMultiplier: 1.1,
    aimLength: 1.82,
    spinControl: 1.15,
    shotTimerSec: 40,
    shaftColor: '#EED6AC',
    buttColor: '#B88928',
    wrapColor: '#7A5416',
    accentColor: '#1D4ED8',
    isCarbonShaft: false,
    unlockRequirementText: 'Pocket 12 balls or win 2 matches',
    requiredBalls: 12,
    requiredWins: 2,
  },
  {
    id: 'glacier-frost',
    name: 'Glacier Frost',
    subtitle: 'High Spin & Control',
    powerMultiplier: 1.03,
    aimLength: 1.72,
    spinControl: 1.3,
    shotTimerSec: 38,
    shaftColor: '#F1DEC0',
    buttColor: '#7DA8C9',
    wrapColor: '#A8CBE4',
    accentColor: '#E0F2FE',
    isCarbonShaft: false,
    unlockRequirementText: 'Pocket 16 balls or win 2 matches',
    requiredBalls: 16,
    requiredWins: 2,
  },
  {
    id: 'steampunk-chrono',
    name: 'Steampunk Chrono',
    subtitle: 'High Force & Time',
    powerMultiplier: 1.14,
    aimLength: 1.62,
    spinControl: 1.06,
    shotTimerSec: 45,
    shaftColor: '#E7CFA4',
    buttColor: '#7C5D32',
    wrapColor: '#5B2E17',
    accentColor: '#D97706',
    isCarbonShaft: false,
    unlockRequirementText: 'Pocket 20 balls or win 3 matches',
    requiredBalls: 20,
    requiredWins: 3,
  },
  {
    id: 'emerald-celtic',
    name: 'Emerald Celtic',
    subtitle: 'Precision Aim',
    powerMultiplier: 1.05,
    aimLength: 2.15,
    spinControl: 1.12,
    shotTimerSec: 38,
    shaftColor: '#F0DAB4',
    buttColor: '#0D5E38',
    wrapColor: '#063D23',
    accentColor: '#E2E8F0',
    isCarbonShaft: false,
    unlockRequirementText: 'Pocket 25 balls or win 3 matches',
    requiredBalls: 25,
    requiredWins: 3,
  },
  {
    id: 'archangel',
    name: 'Archangel',
    subtitle: 'Ultra-Smooth Control',
    powerMultiplier: 1.08,
    aimLength: 1.96,
    spinControl: 1.28,
    shotTimerSec: 42,
    shaftColor: '#F5E3C3',
    buttColor: '#F5F3EE',
    wrapColor: '#E7E2D8',
    accentColor: '#D4AF37',
    isCarbonShaft: false,
    unlockRequirementText: 'Pocket 30 balls or win 4 matches',
    requiredBalls: 30,
    requiredWins: 4,
  },
  {
    id: 'crimson-racer',
    name: 'Crimson Racer',
    subtitle: 'Fast Shot & High Force',
    powerMultiplier: 1.17,
    aimLength: 1.74,
    spinControl: 1.16,
    shotTimerSec: 28,
    shaftColor: '#171C26',
    buttColor: '#111318',
    wrapColor: '#090A0D',
    accentColor: '#EF4444',
    isCarbonShaft: true,
    unlockRequirementText: 'Pocket 36 balls or win 4 matches',
    requiredBalls: 36,
    requiredWins: 4,
  },
  {
    id: 'tiger-imperial',
    name: 'Tiger Imperial',
    subtitle: 'Legendary Max Stats',
    powerMultiplier: 1.2,
    aimLength: 2.36,
    spinControl: 1.38,
    shotTimerSec: 46,
    shaftColor: '#F3DFBA',
    buttColor: '#B56E1A',
    wrapColor: '#2B150A',
    accentColor: '#DC2626',
    isCarbonShaft: false,
    unlockRequirementText: 'Pocket 45 balls or win 5 matches',
    requiredBalls: 45,
    requiredWins: 5,
  },
];

// Logical dimensions for cached cue stick sprite rendering
export const CUE_SPRITE_METRICS = {
  logicalWidth: 356,
  logicalHeight: 34,
  tipX: 8,
  centerY: 17,
  cueLength: 338,
};

const spriteCache = new Map<string, HTMLCanvasElement>();
const previewUrlCache = new Map<string, string>();

function buildTaperPath(
  ctx: CanvasRenderingContext2D,
  x0: number,
  x1: number,
  r0: number,
  r1: number,
  cy: number
) {
  ctx.beginPath();
  ctx.moveTo(x0, cy - r0);
  ctx.lineTo(x1, cy - r1);
  ctx.lineTo(x1, cy + r1);
  ctx.lineTo(x0, cy + r0);
  ctx.closePath();
}

function drawGearIcon(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, color: string) {
  ctx.save();
  ctx.fillStyle = color;
  ctx.strokeStyle = '#291A09';
  ctx.lineWidth = 0.5;
  ctx.beginPath();
  const teeth = 8;
  for (let i = 0; i < teeth * 2; i++) {
    const a = (i * Math.PI) / teeth;
    const rad = i % 2 === 0 ? r : r * 0.72;
    const px = cx + Math.cos(a) * rad;
    const py = cy + Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#2C1B0D';
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.28, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawCueToContext(ctx: CanvasRenderingContext2D, cue: CueStickSpec) {
  const { tipX, centerY: cy, cueLength } = CUE_SPRITE_METRICS;

  const tipEnd = tipX + 4.5;
  const ferruleEnd = tipX + 12.5;
  const shaftEnd = tipX + 178;
  const jointEnd = tipX + 188;
  const forearmEnd = tipX + 248;
  const wrapEnd = tipX + 306;
  const collarButtEnd = tipX + 313;
  const buttEnd = tipX + cueLength - 7;
  const bumperEnd = tipX + cueLength;

  // Helper radius linear interpolation along stick (2.15 -> 6.35)
  const rAt = (x: number) => {
    const t = Math.max(0, Math.min(1, (x - tipX) / cueLength));
    return 2.15 + t * 4.25;
  };

  // 1. Blue Chalk Dome + Leather Tip
  ctx.fillStyle = '#2563EB';
  ctx.beginPath();
  ctx.arc(tipX + 2.2, cy, 2.2, Math.PI / 2, Math.PI * 1.5);
  ctx.lineTo(tipEnd, cy - 2.25);
  ctx.lineTo(tipEnd, cy + 2.25);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#38BDF8';
  ctx.fillRect(tipX + 2.4, cy - 1.8, 2.2, 3.6);

  // 2. Ferrule (Ivory or Titanium-Black for Carbon cues)
  buildTaperPath(ctx, tipEnd, ferruleEnd, rAt(tipEnd), rAt(ferruleEnd), cy);
  ctx.fillStyle = cue.isCarbonShaft ? '#CBD5E1' : '#FFFDF8';
  ctx.fill();

  // 3. Tapered Shaft (Natural Maple Wood Grain OR Matte Woven Carbon-Fiber)
  buildTaperPath(ctx, ferruleEnd, shaftEnd, rAt(ferruleEnd), rAt(shaftEnd), cy);
  ctx.save();
  ctx.clip();
  if (cue.isCarbonShaft) {
    const cGrad = ctx.createLinearGradient(0, cy - 5, 0, cy + 5);
    cGrad.addColorStop(0, '#334155');
    cGrad.addColorStop(0.35, '#1E293B');
    cGrad.addColorStop(0.75, '#0F172A');
    cGrad.addColorStop(1, '#020617');
    ctx.fillStyle = cGrad;
    ctx.fillRect(ferruleEnd, cy - 6, shaftEnd - ferruleEnd, 12);

    // Subtle carbon weave diagonal hatch
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 0.7;
    for (let x = ferruleEnd; x < shaftEnd; x += 5) {
      ctx.beginPath();
      ctx.moveTo(x, cy - 5);
      ctx.lineTo(x + 4, cy + 5);
      ctx.stroke();
    }
  } else {
    const mGrad = ctx.createLinearGradient(0, cy - 5, 0, cy + 5);
    mGrad.addColorStop(0, '#FFF4DE');
    mGrad.addColorStop(0.32, cue.shaftColor);
    mGrad.addColorStop(0.78, '#C8A572');
    mGrad.addColorStop(1, '#8F6A3B');
    ctx.fillStyle = mGrad;
    ctx.fillRect(ferruleEnd, cy - 6, shaftEnd - ferruleEnd, 12);

    // Natural fine wood grain lines
    ctx.strokeStyle = 'rgba(130, 86, 38, 0.22)';
    ctx.lineWidth = 0.55;
    for (let g = -2; g <= 2; g += 1.4) {
      ctx.beginPath();
      ctx.moveTo(ferruleEnd, cy + g);
      ctx.quadraticCurveTo((ferruleEnd + shaftEnd) / 2, cy + g * 0.7, shaftEnd, cy + g);
      ctx.stroke();
    }
  }
  ctx.restore();

  // 4. Joint Collar Rings
  buildTaperPath(ctx, shaftEnd, jointEnd, rAt(shaftEnd) + 0.15, rAt(jointEnd) + 0.15, cy);
  ctx.fillStyle = '#0F172A';
  ctx.fill();
  buildTaperPath(ctx, shaftEnd + 1.5, jointEnd - 1.5, rAt(shaftEnd) + 0.2, rAt(jointEnd) + 0.2, cy);
  ctx.fillStyle =
    cue.id === 'cyber-phantom'
      ? '#38BDF8'
      : cue.id === 'crimson-racer'
      ? '#EF4444'
      : cue.id === 'glacier-frost' || cue.id === 'emerald-celtic'
      ? '#E2E8F0'
      : '#E5C158';
  ctx.fill();

  // 5. Forearm, Wrap & Butt Sleeve Base + Cue-Specific Signature Artwork
  buildTaperPath(ctx, jointEnd, buttEnd, rAt(jointEnd), rAt(buttEnd), cy);
  ctx.save();
  ctx.clip();

  // Forearm background
  ctx.fillStyle = cue.buttColor;
  ctx.fillRect(jointEnd, cy - 8, forearmEnd - jointEnd, 16);

  // Wrap background
  ctx.fillStyle = cue.wrapColor;
  ctx.fillRect(forearmEnd, cy - 8, wrapEnd - forearmEnd, 16);

  // Butt collar + Butt sleeve
  ctx.fillStyle = cue.buttColor;
  ctx.fillRect(wrapEnd, cy - 8, buttEnd - wrapEnd, 16);

  // Bespoke artwork per one of the 10 signature cues
  switch (cue.id) {
    case 'royal-monarch': {
      // Pearl diamond spear on forearm + gold filigree rings
      ctx.fillStyle = '#F8FAFC';
      ctx.beginPath();
      ctx.moveTo(jointEnd + 10, cy);
      ctx.lineTo(jointEnd + 28, cy - 2.3);
      ctx.lineTo(jointEnd + 42, cy);
      ctx.lineTo(jointEnd + 28, cy + 2.3);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#E5C158';
      ctx.lineWidth = 0.7;
      ctx.stroke();

      // Gold collar bands
      ctx.fillStyle = '#D4AF37';
      ctx.fillRect(jointEnd + 2, cy - 7, 3, 14);
      ctx.fillRect(forearmEnd - 4, cy - 7, 4, 14);
      ctx.fillRect(wrapEnd, cy - 7, 5, 14);

      // Gold Royal Crown emblem + Ruby dot on butt
      ctx.fillStyle = '#FDE047';
      const cx = wrapEnd + 18;
      ctx.beginPath();
      ctx.moveTo(cx - 5, cy + 2.8);
      ctx.lineTo(cx - 6, cy - 2.8);
      ctx.lineTo(cx - 2.5, cy - 0.5);
      ctx.lineTo(cx, cy - 3.4);
      ctx.lineTo(cx + 2.5, cy - 0.5);
      ctx.lineTo(cx + 6, cy - 2.8);
      ctx.lineTo(cx + 5, cy + 2.8);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#DC2626';
      ctx.beginPath();
      ctx.arc(buttEnd - 7, cy, 1.8, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'dragons-breath': {
      // Glowing magma red-orange core vein in forearm
      const magGrad = ctx.createLinearGradient(jointEnd + 8, cy, forearmEnd, cy);
      magGrad.addColorStop(0, '#7F1D1D');
      magGrad.addColorStop(0.5, '#FB923C');
      magGrad.addColorStop(1, '#DC2626');
      ctx.fillStyle = magGrad;
      ctx.beginPath();
      ctx.ellipse(jointEnd + 32, cy, 18, 2.2, 0.08, 0, Math.PI * 2);
      ctx.fill();

      // Dragon-scale spiral bands along wrap
      ctx.strokeStyle = '#F59E0B';
      ctx.lineWidth = 1.2;
      for (let x = forearmEnd + 4; x < wrapEnd; x += 11) {
        ctx.beginPath();
        ctx.moveTo(x, cy - 6);
        ctx.lineTo(x + 7, cy + 6);
        ctx.stroke();
      }

      // Crimson-gold dragon relief flame on butt
      ctx.fillStyle = '#F97316';
      ctx.beginPath();
      ctx.moveTo(wrapEnd + 6, cy + 3);
      ctx.quadraticCurveTo(wrapEnd + 16, cy - 4.5, buttEnd - 5, cy);
      ctx.quadraticCurveTo(wrapEnd + 16, cy + 4.5, wrapEnd + 6, cy - 2);
      ctx.fill();
      break;
    }

    case 'cyber-phantom': {
      // Full matte carbon + electric cyan neon circuit traces
      ctx.strokeStyle = 'rgba(255,255,255,0.09)';
      ctx.lineWidth = 0.7;
      for (let x = jointEnd; x < buttEnd; x += 5) {
        ctx.beginPath();
        ctx.moveTo(x, cy - 6);
        ctx.lineTo(x + 4, cy + 6);
        ctx.stroke();
      }

      // Neon cyan glow trace
      ctx.strokeStyle = '#22D3EE';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(jointEnd + 4, cy - 2.3);
      ctx.lineTo(jointEnd + 22, cy - 2.3);
      ctx.lineTo(jointEnd + 28, cy);
      ctx.lineTo(forearmEnd - 3, cy);
      ctx.moveTo(jointEnd + 4, cy + 2.3);
      ctx.lineTo(jointEnd + 22, cy + 2.3);
      ctx.lineTo(jointEnd + 28, cy);
      ctx.stroke();

      // Butt glowing cyan circuit bars
      ctx.strokeStyle = '#38BDF8';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(wrapEnd + 3, cy - 2.6);
      ctx.lineTo(buttEnd - 7, cy - 2.6);
      ctx.moveTo(wrapEnd + 3, cy + 2.6);
      ctx.lineTo(buttEnd - 7, cy + 2.6);
      ctx.stroke();
      ctx.fillStyle = '#E0F2FE';
      ctx.fillRect(wrapEnd + 1, cy - 6, 2.4, 12);
      ctx.fillRect(buttEnd - 5, cy - 6, 2.4, 12);
      break;
    }

    case 'golden-pharaoh': {
      // Brushed gold + lapis-blue Egyptian chevron bands & hieroglyph ticks
      ctx.fillStyle = '#1E3A8A';
      ctx.fillRect(jointEnd + 3, cy - 6, 5, 12);
      ctx.fillRect(forearmEnd - 9, cy - 6, 6, 12);
      ctx.fillRect(wrapEnd + 3, cy - 6, 4, 12);
      ctx.fillStyle = '#06B6D4';
      ctx.fillRect(forearmEnd - 5, cy - 6, 2.5, 12);
      ctx.fillRect(buttEnd - 9, cy - 6, 3, 12);

      // Engraved hieroglyphic micro bands
      ctx.strokeStyle = '#422006';
      ctx.lineWidth = 0.85;
      for (let x = forearmEnd + 5; x < wrapEnd - 4; x += 6) {
        ctx.strokeRect(x, cy - 2.4, 3.2, 4.8);
      }
      // Gold cartouche center on butt
      ctx.strokeStyle = '#FEF08A';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(wrapEnd + 10, cy - 2.5, 12, 5, 2.5);
      ctx.stroke();
      break;
    }

    case 'glacier-frost': {
      // Icy frost crystal facets + luminous white snowflake on butt
      const iceGrad = ctx.createLinearGradient(jointEnd, cy - 6, buttEnd, cy + 6);
      iceGrad.addColorStop(0, '#E0F2FE');
      iceGrad.addColorStop(0.5, '#93C5FD');
      iceGrad.addColorStop(1, '#3B82F6');
      ctx.fillStyle = iceGrad;
      ctx.fillRect(jointEnd, cy - 6, forearmEnd - jointEnd, 12);

      ctx.strokeStyle = 'rgba(255,255,255,0.75)';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(jointEnd + 8, cy);
      ctx.lineTo(jointEnd + 38, cy - 3);
      ctx.lineTo(jointEnd + 38, cy + 3);
      ctx.closePath();
      ctx.stroke();

      // Silver filigree collars
      ctx.fillStyle = '#E2E8F0';
      ctx.fillRect(forearmEnd - 3, cy - 6, 3, 12);
      ctx.fillRect(wrapEnd, cy - 6, 3.5, 12);

      // Snowflake emblem on butt
      const sx = wrapEnd + 17;
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1;
      for (let a = 0; a < 3; a++) {
        const ang = (a * Math.PI) / 3;
        ctx.beginPath();
        ctx.moveTo(sx - Math.cos(ang) * 4.2, cy - Math.sin(ang) * 4.2);
        ctx.lineTo(sx + Math.cos(ang) * 4.2, cy + Math.sin(ang) * 4.2);
        ctx.stroke();
      }
      break;
    }

    case 'steampunk-chrono': {
      // Brass & copper plates + mechanical gears + stitched brown leather grip
      ctx.fillStyle = '#B45309';
      ctx.fillRect(jointEnd + 4, cy - 6, 3, 12);
      drawGearIcon(ctx, jointEnd + 22, cy - 1, 3.8, '#F59E0B');
      drawGearIcon(ctx, jointEnd + 31, cy + 1.2, 3.2, '#D97706');
      drawGearIcon(ctx, jointEnd + 41, cy - 0.8, 3.6, '#FBBF24');

      // Stitched leather grip cross-hash
      ctx.strokeStyle = 'rgba(245, 208, 169, 0.32)';
      ctx.lineWidth = 0.7;
      for (let x = forearmEnd + 4; x < wrapEnd; x += 8) {
        ctx.beginPath();
        ctx.moveTo(x, cy - 4.5);
        ctx.lineTo(x + 4, cy + 4.5);
        ctx.stroke();
      }

      // Watch-gear butt cap
      drawGearIcon(ctx, wrapEnd + 16, cy, 4.6, '#F59E0B');
      break;
    }

    case 'emerald-celtic': {
      // Deep emerald wood + red/gold points + silver Celtic knotwork
      ctx.fillStyle = '#7F1D1D';
      ctx.beginPath();
      ctx.moveTo(jointEnd + 10, cy);
      ctx.lineTo(jointEnd + 38, cy - 2.6);
      ctx.lineTo(jointEnd + 38, cy + 2.6);
      ctx.closePath();
      ctx.fill();

      // Silver Celtic knot bands
      ctx.strokeStyle = '#F1F5F9';
      ctx.lineWidth = 1;
      for (let x = forearmEnd - 12; x < forearmEnd - 1; x += 4.5) {
        ctx.beginPath();
        ctx.arc(x, cy, 1.8, 0, Math.PI * 2);
        ctx.stroke();
      }
      // Intertwined Celtic loops on butt
      const kx = wrapEnd + 16;
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.ellipse(kx - 4, cy, 4, 2.8, 0.35, 0, Math.PI * 2);
      ctx.ellipse(kx + 4, cy, 4, 2.8, -0.35, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }

    case 'archangel': {
      // Pearlescent white & gold feathered angel-wing filigree + celestial gold star
      ctx.fillStyle = '#D4AF37';
      ctx.fillRect(jointEnd + 2, cy - 6, 3, 12);
      ctx.fillRect(forearmEnd - 3, cy - 6, 3, 12);
      ctx.fillRect(wrapEnd, cy - 6, 3.5, 12);

      // Feathered gold angel wing strokes
      ctx.strokeStyle = '#C99B32';
      ctx.lineWidth = 0.9;
      for (let f = 0; f < 4; f++) {
        ctx.beginPath();
        ctx.moveTo(jointEnd + 14, cy);
        ctx.quadraticCurveTo(jointEnd + 28, cy - 3.6 + f * 1.9, forearmEnd - 8, cy - 1.5 + f);
        ctx.stroke();
      }

      // 8-point celestial gold star on butt
      const ax = wrapEnd + 17;
      ctx.strokeStyle = '#D4AF37';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(ax - 5, cy);
      ctx.lineTo(ax + 5, cy);
      ctx.moveTo(ax, cy - 4.4);
      ctx.lineTo(ax, cy + 4.4);
      ctx.moveTo(ax - 3.2, cy - 3.2);
      ctx.lineTo(ax + 3.2, cy + 3.2);
      ctx.moveTo(ax - 3.2, cy + 3.2);
      ctx.lineTo(ax + 3.2, cy - 3.2);
      ctx.stroke();
      break;
    }

    case 'crimson-racer': {
      // Carbon fiber + perforated racing grip + sharp crimson & silver aero stripes
      ctx.fillStyle = '#DC2626';
      ctx.beginPath();
      ctx.moveTo(jointEnd + 6, cy - 1.4);
      ctx.lineTo(forearmEnd, cy - 3.4);
      ctx.lineTo(forearmEnd, cy - 1.1);
      ctx.lineTo(jointEnd + 6, cy + 0.3);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#E2E8F0';
      ctx.fillRect(jointEnd + 6, cy + 1.5, forearmEnd - jointEnd - 6, 1.4);

      // Perforated grip dots
      ctx.fillStyle = '#334155';
      for (let x = forearmEnd + 4; x < wrapEnd - 2; x += 5) {
        ctx.fillRect(x, cy - 3, 2, 1.4);
        ctx.fillRect(x + 2, cy + 1.6, 2, 1.4);
      }

      // Crimson aero chevrons on butt
      ctx.fillStyle = '#EF4444';
      ctx.beginPath();
      ctx.moveTo(wrapEnd + 3, cy - 3.4);
      ctx.lineTo(buttEnd - 6, cy);
      ctx.lineTo(wrapEnd + 3, cy + 3.4);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#CBD5E1';
      ctx.fillRect(buttEnd - 5, cy - 6, 3.5, 12);
      break;
    }

    case 'tiger-imperial': {
      // Golden-amber tiger stripes + dark ebony wrap + ruby-gold butt
      ctx.strokeStyle = '#3E1C07';
      ctx.lineWidth = 1.6;
      for (let x = jointEnd + 6; x < forearmEnd - 4; x += 6.5) {
        ctx.beginPath();
        ctx.moveTo(x, cy - 5);
        ctx.quadraticCurveTo(x + 2.5, cy, x - 1, cy + 5);
        ctx.stroke();
      }

      // Gold collar bands
      ctx.fillStyle = '#F59E0B';
      ctx.fillRect(forearmEnd - 3, cy - 6, 3, 12);
      ctx.fillRect(wrapEnd, cy - 6, 4.5, 12);

      // Ruby diamond in gold bezel on butt
      ctx.fillStyle = '#5B111A';
      ctx.fillRect(wrapEnd + 4.5, cy - 6, buttEnd - wrapEnd - 4.5, 12);
      const rx = wrapEnd + 17;
      ctx.fillStyle = '#EF4444';
      ctx.beginPath();
      ctx.moveTo(rx, cy - 3.4);
      ctx.lineTo(rx + 4.5, cy);
      ctx.lineTo(rx, cy + 3.4);
      ctx.lineTo(rx - 4.5, cy);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#FDE047';
      ctx.lineWidth = 0.9;
      ctx.stroke();
      break;
    }
  }

  // Subtle decorative grip bands edge
  ctx.fillStyle = cue.accentColor;
  ctx.fillRect(collarButtEnd - 1.5, cy - 7, 1.5, 14);
  ctx.restore();

  // 6. Butt Cap Ring & Bumper
  buildTaperPath(ctx, buttEnd, bumperEnd, rAt(buttEnd), rAt(bumperEnd), cy);
  ctx.fillStyle = cue.accentColor;
  ctx.fill();
  ctx.fillStyle = '#090D16';
  ctx.fillRect(bumperEnd - 3.5, cy - rAt(bumperEnd) + 0.6, 3.5, (rAt(bumperEnd) - 0.6) * 2);

  // 7. Full-Length Cylindrical Specular Gloss Highlight & Bottom Ambient Shadow
  buildTaperPath(ctx, ferruleEnd, bumperEnd, rAt(ferruleEnd), rAt(bumperEnd), cy);
  ctx.save();
  ctx.clip();
  const cylShade = ctx.createLinearGradient(0, cy - 7, 0, cy + 7);
  cylShade.addColorStop(0, 'rgba(255,255,255,0.42)');
  cylShade.addColorStop(0.24, 'rgba(255,255,255,0.16)');
  cylShade.addColorStop(0.55, 'rgba(0,0,0,0)');
  cylShade.addColorStop(1, 'rgba(0,0,0,0.46)');
  ctx.fillStyle = cylShade;
  ctx.fillRect(ferruleEnd, cy - 8, bumperEnd - ferruleEnd, 16);
  ctx.restore();
}

/**
 * Returns a cached high-DPI offscreen canvas sprite for the given cue stick.
 * Enables 60/120 FPS drawImage rendering during rotation without re-tessellating paths.
 */
export function getCueSprite(cue: CueStickSpec, dpr: number): HTMLCanvasElement {
  const bucketDpr = Math.min(3, Math.max(1.5, Math.round(dpr * 2) / 2));
  const key = `${cue.id}@${bucketDpr}`;
  const existing = spriteCache.get(key);
  if (existing) return existing;

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(CUE_SPRITE_METRICS.logicalWidth * bucketDpr);
  canvas.height = Math.round(CUE_SPRITE_METRICS.logicalHeight * bucketDpr);
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.scale(bucketDpr, bucketDpr);
    drawCueToContext(ctx, cue);
  }
  spriteCache.set(key, canvas);
  return canvas;
}

/**
 * Returns a cached data URL image preview of the high-DPI cue sprite for Armory UI cards.
 */
export function getCuePreviewDataUrl(cue: CueStickSpec): string {
  const cached = previewUrlCache.get(cue.id);
  if (cached) return cached;
  const sprite = getCueSprite(cue, 2.5);
  const url = sprite.toDataURL('image/png');
  previewUrlCache.set(cue.id, url);
  return url;
}

const STATS_KEY = 'majlis_pool_career_v1';
const EQUIPPED_KEY = 'majlis_pool_equipped_cue_v2';

export function loadPoolCareerStats(): PoolCareerStats {
  try {
    const raw = localStorage.getItem(STATS_KEY);
    if (!raw) return { ballsPocketed: 0, wins: 0 };
    const parsed = JSON.parse(raw) as Partial<PoolCareerStats>;
    return {
      ballsPocketed: Math.max(0, Number(parsed.ballsPocketed) || 0),
      wins: Math.max(0, Number(parsed.wins) || 0),
    };
  } catch {
    return { ballsPocketed: 0, wins: 0 };
  }
}

export function savePoolCareerStats(stats: PoolCareerStats): void {
  try {
    localStorage.setItem(STATS_KEY, JSON.stringify(stats));
  } catch {
    // ignore storage errors
  }
}

export function isCueUnlocked(cue: CueStickSpec, stats: PoolCareerStats): boolean {
  if (cue.requiredBalls === 0 && cue.requiredWins === 0) return true;
  return stats.ballsPocketed >= cue.requiredBalls || stats.wins >= cue.requiredWins;
}

export function loadEquippedCueId(stats: PoolCareerStats): string {
  try {
    const saved = localStorage.getItem(EQUIPPED_KEY);
    const cue = CUE_ARMORY.find((c) => c.id === saved);
    if (cue && isCueUnlocked(cue, stats)) return cue.id;
  } catch {
    // ignore
  }
  return CUE_ARMORY[0].id;
}

export function saveEquippedCueId(id: string): void {
  try {
    localStorage.setItem(EQUIPPED_KEY, id);
  } catch {
    // ignore
  }
}
