import React, { useEffect, useRef } from 'react';
import { usePrefersReducedMotion } from '../../hooks/useMotion';

interface Ember {
  x: number;
  y: number;
  r: number;
  vy: number;
  vx: number;
  life: number;
  maxLife: number;
  hue: number;
}

/**
 * Fixed full-page backdrop: drifting embers, crimson haze, grain and scanlines.
 * Sits behind everything (z-0) and never captures pointer events.
 */
export const AmbientBackground: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const reducedMotion = usePrefersReducedMotion();

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || reducedMotion) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = 0;
    let height = 0;
    let frame = 0;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const embers: Ember[] = [];

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const spawn = (): Ember => ({
      x: Math.random() * width,
      y: height + 10,
      r: Math.random() * 1.6 + 0.4,
      vy: -(Math.random() * 0.6 + 0.25),
      vx: (Math.random() - 0.5) * 0.3,
      life: 0,
      maxLife: Math.random() * 500 + 400,
      hue: Math.random() < 0.7 ? 352 : 14,
    });

    const count = Math.min(40, Math.floor(window.innerWidth / 36));
    resize();
    for (let i = 0; i < count; i++) {
      const e = spawn();
      e.y = Math.random() * height;
      e.life = Math.random() * e.maxLife;
      embers.push(e);
    }

    const tick = () => {
      ctx.clearRect(0, 0, width, height);
      ctx.globalCompositeOperation = 'lighter';

      for (let i = 0; i < embers.length; i++) {
        const e = embers[i];
        e.life++;
        e.x += e.vx + Math.sin((e.life + i * 40) / 60) * 0.25;
        e.y += e.vy;

        const t = e.life / e.maxLife;
        const alpha = Math.sin(Math.PI * Math.min(t, 1)) * 0.85;
        if (t >= 1 || e.y < -10) {
          embers[i] = spawn();
          continue;
        }

        const g = ctx.createRadialGradient(e.x, e.y, 0, e.x, e.y, e.r * 6);
        g.addColorStop(0, `hsla(${e.hue}, 100%, 62%, ${alpha})`);
        g.addColorStop(1, `hsla(${e.hue}, 100%, 50%, 0)`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.r * 6, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.globalCompositeOperation = 'source-over';
      frame = requestAnimationFrame(tick);
    };

    const onVisibility = () => {
      cancelAnimationFrame(frame);
      if (!document.hidden) frame = requestAnimationFrame(tick);
    };

    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', onVisibility);
    frame = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [reducedMotion]);

  return (
    <div aria-hidden className="fixed inset-0 z-0 pointer-events-none overflow-hidden">
      <canvas ref={canvasRef} className="absolute inset-0 w-full h-full opacity-80" />

      {/* Film grain + scanlines */}
      <div className="absolute -inset-[10%] grain opacity-[0.06] mix-blend-overlay" />
      <div className="absolute inset-0 scanlines opacity-60" />
      {/* Vignette */}
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_40%,rgba(0,0,0,0.75)_100%)]" />
    </div>
  );
};
