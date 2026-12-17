import React, { useEffect, useRef } from 'react';
import { loadVictoryFxId, useCosmeticsPreferences, VictoryFxId } from '../services/cosmeticsService';

interface Props {
  active: boolean;
  fxOverride?: VictoryFxId;
}

interface FireworkRocket {
  x: number;
  y: number;
  vy: number;
  targetY: number;
  color: string;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  alpha: number;
  decay: number;
  size: number;
  color: string;
  rot: number;
  vRot: number;
  kind: 'spark' | 'coin' | 'crown' | 'dust';
  bounces?: number;
}

const FIREWORK_COLORS = ['#FBBF24', '#34D399', '#38BDF8', '#F472B6', '#A78BFA', '#FB7185'];

export const VictoryCelebrationCanvas: React.FC<Props> = ({ active, fxOverride }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const { victoryFxId } = useCosmeticsPreferences();
  const activeFx = fxOverride || victoryFxId || loadVictoryFxId();

  useEffect(() => {
    if (!active) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let width = 0;
    let height = 0;
    const rockets: FireworkRocket[] = [];
    const particles: Particle[] = [];
    let spawnCooldown = 0;

    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const rect = canvas.getBoundingClientRect();
      width = Math.max(300, rect.width || window.innerWidth);
      height = Math.max(300, rect.height || window.innerHeight);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    const spawnFireworkBurst = (x: number, y: number, color: string) => {
      const count = 42;
      for (let i = 0; i < count; i++) {
        const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.18;
        const speed = 1.6 + Math.random() * 4.4;
        particles.push({
          x,
          y,
          vx: Math.cos(ang) * speed,
          vy: Math.sin(ang) * speed,
          alpha: 1,
          decay: 0.012 + Math.random() * 0.011,
          size: 2 + Math.random() * 2.2,
          color,
          rot: 0,
          vRot: 0,
          kind: 'spark',
        });
      }
    };

    const seedInitialWave = () => {
      if (activeFx === 'fireworks') {
        spawnFireworkBurst(width * 0.3, height * 0.32, FIREWORK_COLORS[0]);
        spawnFireworkBurst(width * 0.7, height * 0.28, FIREWORK_COLORS[2]);
      } else if (activeFx === 'coins') {
        for (let i = 0; i < 24; i++) {
          particles.push({
            x: Math.random() * width,
            y: -20 - Math.random() * height * 0.45,
            vx: (Math.random() - 0.5) * 1.6,
            vy: 2.2 + Math.random() * 2.8,
            alpha: 1,
            decay: 0.0025,
            size: 11 + Math.random() * 6,
            color: '#FBBF24',
            rot: Math.random() * Math.PI * 2,
            vRot: 0.08 + Math.random() * 0.12,
            kind: 'coin',
            bounces: 0,
          });
        }
      } else {
        for (let i = 0; i < 18; i++) {
          particles.push({
            x: Math.random() * width,
            y: -25 - Math.random() * height * 0.4,
            vx: (Math.random() - 0.5) * 1.1,
            vy: 1.5 + Math.random() * 2.1,
            alpha: 1,
            decay: 0.0025,
            size: 16 + Math.random() * 7,
            color: '#FDE047',
            rot: (Math.random() - 0.5) * 0.4,
            vRot: (Math.random() - 0.5) * 0.03,
            kind: 'crown',
          });
        }
      }
    };

    seedInitialWave();

    const drawCoin = (p: Particle) => {
      const spinX = Math.max(0.24, Math.abs(Math.cos(p.rot)));
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.scale(spinX, 1);
      ctx.globalAlpha = p.alpha;

      const r = p.size;
      const g = ctx.createRadialGradient(-r * 0.25, -r * 0.25, r * 0.1, 0, 0, r);
      g.addColorStop(0, '#FEF9C3');
      g.addColorStop(0.45, '#FACC15');
      g.addColorStop(0.85, '#CA8A04');
      g.addColorStop(1, '#854D0E');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = '#FEF08A';
      ctx.lineWidth = 1.4;
      ctx.stroke();

      ctx.fillStyle = '#78350F';
      ctx.font = `bold ${Math.round(r * 1.05)}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(Math.round(p.size) % 2 === 0 ? '★' : '$', 0, 0.5);
      ctx.restore();
    };

    const drawCrown = (p: Particle) => {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.globalAlpha = p.alpha;
      const s = p.size;

      ctx.shadowColor = 'rgba(251, 191, 36, 0.75)';
      ctx.shadowBlur = 10;

      const g = ctx.createLinearGradient(-s, -s, s, s);
      g.addColorStop(0, '#FEF08A');
      g.addColorStop(0.55, '#F59E0B');
      g.addColorStop(1, '#B45309');
      ctx.fillStyle = g;

      ctx.beginPath();
      ctx.moveTo(-s * 0.68, s * 0.42);
      ctx.lineTo(-s * 0.82, -s * 0.36);
      ctx.lineTo(-s * 0.35, -s * 0.02);
      ctx.lineTo(0, -s * 0.58);
      ctx.lineTo(s * 0.35, -s * 0.02);
      ctx.lineTo(s * 0.82, -s * 0.36);
      ctx.lineTo(s * 0.68, s * 0.42);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = '#FFFBEB';
      ctx.lineWidth = 1.1;
      ctx.stroke();

      ctx.fillStyle = '#FEF08A';
      ctx.fillRect(-s * 0.66, s * 0.42, s * 1.32, s * 0.16);
      ctx.restore();
    };

    let last = performance.now();
    const tick = (now: number) => {
      const dtScale = Math.min(2, (now - last) / 16.666);
      last = now;

      ctx.clearRect(0, 0, width, height);

      spawnCooldown -= dtScale;
      if (spawnCooldown <= 0) {
        if (activeFx === 'fireworks') {
          spawnCooldown = 26 + Math.random() * 22;
          rockets.push({
            x: width * (0.15 + Math.random() * 0.7),
            y: height + 10,
            vy: -(7.2 + Math.random() * 3.5),
            targetY: height * (0.16 + Math.random() * 0.32),
            color: FIREWORK_COLORS[Math.floor(Math.random() * FIREWORK_COLORS.length)],
          });
        } else if (activeFx === 'coins') {
          spawnCooldown = 5;
          if (particles.length < 75) {
            particles.push({
              x: Math.random() * width,
              y: -20,
              vx: (Math.random() - 0.5) * 1.8,
              vy: 2.5 + Math.random() * 2.5,
              alpha: 1,
              decay: 0.0022,
              size: 10 + Math.random() * 6,
              color: '#FBBF24',
              rot: Math.random() * Math.PI * 2,
              vRot: 0.09 + Math.random() * 0.12,
              kind: 'coin',
              bounces: 0,
            });
          }
        } else {
          spawnCooldown = 7;
          if (particles.length < 65) {
            particles.push({
              x: Math.random() * width,
              y: -22,
              vx: (Math.random() - 0.5) * 1.1,
              vy: 1.6 + Math.random() * 1.9,
              alpha: 1,
              decay: 0.0025,
              size: 14 + Math.random() * 7,
              color: '#FDE047',
              rot: (Math.random() - 0.5) * 0.35,
              vRot: (Math.random() - 0.5) * 0.028,
              kind: 'crown',
            });
            particles.push({
              x: Math.random() * width,
              y: -8,
              vx: (Math.random() - 0.5) * 0.8,
              vy: 1.2 + Math.random() * 1.4,
              alpha: 0.9,
              decay: 0.006,
              size: 2.2 + Math.random() * 2,
              color: '#FEF08A',
              rot: 0,
              vRot: 0,
              kind: 'dust',
            });
          }
        }
      }

      for (let i = rockets.length - 1; i >= 0; i--) {
        const r = rockets[i];
        r.y += r.vy * dtScale;
        r.vy += 0.07 * dtScale;

        ctx.save();
        ctx.fillStyle = r.color;
        ctx.shadowColor = r.color;
        ctx.shadowBlur = 10;
        ctx.beginPath();
        ctx.arc(r.x, r.y, 2.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        if (r.y <= r.targetY || r.vy >= 0) {
          spawnFireworkBurst(r.x, r.y, r.color);
          rockets.splice(i, 1);
        }
      }

      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.x += p.vx * dtScale;
        p.y += p.vy * dtScale;
        p.rot += p.vRot * dtScale;

        if (p.kind === 'spark') {
          p.vy += 0.055 * dtScale;
          p.vx *= 0.985;
          p.alpha -= p.decay * dtScale;

          ctx.save();
          ctx.globalAlpha = Math.max(0, p.alpha);
          ctx.fillStyle = p.color;
          ctx.shadowColor = p.color;
          ctx.shadowBlur = 8;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        } else if (p.kind === 'coin') {
          p.vy += 0.09 * dtScale;
          if (p.y > height - p.size - 6 && p.vy > 0 && (p.bounces || 0) < 2) {
            p.y = height - p.size - 6;
            p.vy = -p.vy * 0.45;
            p.bounces = (p.bounces || 0) + 1;
          }
          if (p.y > height + 30) {
            particles.splice(i, 1);
            continue;
          }
          drawCoin(p);
        } else if (p.kind === 'crown') {
          p.vx += Math.sin(now * 0.003 + i) * 0.018 * dtScale;
          if (p.y > height + 35) {
            particles.splice(i, 1);
            continue;
          }
          drawCrown(p);
        } else {
          p.alpha -= p.decay * dtScale;
          ctx.save();
          ctx.globalAlpha = Math.max(0, p.alpha);
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        if (p.alpha <= 0) {
          particles.splice(i, 1);
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [active, activeFx]);

  if (!active) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="fixed inset-0 w-full h-full pointer-events-none z-[55]"
    />
  );
};
