import React, { useEffect, useRef, useState } from 'react';
import { usePrefersReducedMotion } from '../../hooks/useMotion';

type PacketKind = 'human' | 'flood' | 'bot';

interface Packet {
  kind: PacketKind;
  blocked: boolean;
  x: number;
  y: number;
  startY: number;
  apiY: number;
  speed: number;
  passed: boolean;
}

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  color: string;
}

interface Impact {
  y: number;
  age: number;
  color: string;
}

interface Client {
  ip: string;
  y: number;
  tokens: number;
}

export interface WallEvent {
  id: number;
  status: 200 | 429 | 403;
  ip: string;
  reason: string;
}

const COLORS: Record<PacketKind, string> = {
  human: '#e5e1e4',
  flood: '#ef233c',
  bot: '#ff5a36',
};

const BUCKET_CAPACITY = 4;
const REFILL_PER_SEC = 1.2;
const API_ROUTES = ['/v1/orders', '/v1/auth', '/v1/search'];
const BOT_AGENTS = ['headless-chrome', 'python-requests', 'curl/8.4', 'scrapy/2.11'];

/**
 * Animated visual of Limitzz as a wall between clients and APIs.
 * Each client owns a token bucket; floods drain it and get 429s, bot signatures are rejected outright.
 */
export const ShieldWall: React.FC<{ className?: string }> = ({ className = '' }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const reducedMotion = usePrefersReducedMotion();
  const statsRef = useRef({ allowed: 0, limited: 0, bots: 0 });
  const [stats, setStats] = useState({ allowed: 0, limited: 0, bots: 0 });
  const [events, setEvents] = useState<WallEvent[]>([]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let W = 0;
    let H = 0;
    let frame = 0;
    let last = performance.now();
    let spawnTimer = 0;
    let floodTimer = 2;
    let eventId = 0;
    let wallPulse = 0;
    let disposed = false;

    const packets: Packet[] = [];
    const sparks: Spark[] = [];
    const impacts: Impact[] = [];
    const clients: Client[] = Array.from({ length: 6 }, (_, i) => ({
      ip: `10.0.${Math.floor(Math.random() * 9) + 1}.${(i + 3) * 17}`,
      y: 0,
      tokens: BUCKET_CAPACITY,
    }));

    const wallX = () => W * 0.56;
    const clientX = () => W * 0.07;
    const apiX = () => W * 0.92;
    const apiY = (i: number) => H * (0.25 + i * 0.25);

    const resize = () => {
      W = wrap.clientWidth;
      H = wrap.clientHeight;
      canvas.width = W * dpr;
      canvas.height = H * dpr;
      canvas.style.width = `${W}px`;
      canvas.style.height = `${H}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      clients.forEach((c, i) => (c.y = H * (0.12 + i * (0.76 / (clients.length - 1)))));
    };

    const pushEvent = (status: WallEvent['status'], ip: string, reason: string) => {
      const evt = { id: ++eventId, status, ip, reason };
      setEvents(prev => [evt, ...prev].slice(0, 5));
    };

    const fire = (clientIdx: number, kind: PacketKind) => {
      if (disposed) return;
      const c = clients[clientIdx];
      let blocked = false;
      if (kind === 'bot') {
        blocked = true;
      } else if (c.tokens >= 1) {
        c.tokens -= 1;
      } else {
        blocked = true;
      }
      const route = Math.floor(Math.random() * API_ROUTES.length);
      packets.push({
        kind,
        blocked,
        x: clientX(),
        y: c.y,
        startY: c.y,
        apiY: apiY(route),
        speed: kind === 'flood' ? 300 : kind === 'bot' ? 220 : 170 + Math.random() * 60,
        passed: false,
      });

      if (blocked) {
        if (kind === 'bot') {
          statsRef.current.bots++;
          if (Math.random() < 0.8) {
            pushEvent(403, c.ip, `bot detected · ${BOT_AGENTS[Math.floor(Math.random() * BOT_AGENTS.length)]}`);
          }
        } else {
          statsRef.current.limited++;
          if (Math.random() < 0.35) pushEvent(429, c.ip, 'limit reached · Retry-After: 1s');
        }
      } else {
        statsRef.current.allowed++;
        if (Math.random() < 0.12) pushEvent(200, c.ip, `allowed → ${API_ROUTES[route]}`);
      }
    };

    const shatter = (x: number, y: number, color: string) => {
      impacts.push({ y, age: 0, color });
      wallPulse = 1;
      for (let i = 0; i < 14; i++) {
        const a = Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.2;
        const s = Math.random() * 180 + 60;
        sparks.push({ x, y, vx: -Math.abs(Math.sin(a) * s), vy: Math.cos(a) * s, life: 1, color });
      }
    };

    const drawHexColumn = (x: number, w: number, t: number) => {
      const size = 9;
      const h = size * Math.sqrt(3);
      for (let row = -1; row * h < H + h; row++) {
        for (let col = 0; col < 2; col++) {
          const cx = x - w / 2 + col * size * 1.5 + 4;
          const cy = row * h + (col % 2 ? h / 2 : 0);
          const wave = 0.5 + 0.5 * Math.sin(t * 2 + cy / 40);
          ctx.strokeStyle = `rgba(239, 35, 60, ${0.18 + wave * 0.25 + wallPulse * 0.3})`;
          ctx.lineWidth = 1;
          ctx.beginPath();
          for (let k = 0; k < 6; k++) {
            const ang = (Math.PI / 3) * k;
            const px = cx + size * 0.9 * Math.cos(ang);
            const py = cy + size * 0.9 * Math.sin(ang);
            if (k === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.stroke();
        }
      }
    };

    const draw = (t: number) => {
      ctx.clearRect(0, 0, W, H);
      const wx = wallX();

      // Connection rails
      ctx.setLineDash([2, 6]);
      ctx.lineWidth = 1;
      clients.forEach(c => {
        ctx.strokeStyle = 'rgba(255,255,255,0.06)';
        ctx.beginPath();
        ctx.moveTo(clientX(), c.y);
        ctx.lineTo(wx, c.y);
        ctx.stroke();
      });
      API_ROUTES.forEach((_, i) => {
        ctx.strokeStyle = 'rgba(78,222,163,0.10)';
        ctx.beginPath();
        ctx.moveTo(wx, apiY(i));
        ctx.lineTo(apiX(), apiY(i));
        ctx.stroke();
      });
      ctx.setLineDash([]);

      // Wall glow
      const glow = ctx.createLinearGradient(wx - 60, 0, wx + 60, 0);
      glow.addColorStop(0, 'rgba(239,35,60,0)');
      glow.addColorStop(0.5, `rgba(239,35,60,${0.16 + wallPulse * 0.18})`);
      glow.addColorStop(1, 'rgba(239,35,60,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(wx - 60, 0, 120, H);
      drawHexColumn(wx, 22, t);
      ctx.fillStyle = `rgba(255, 90, 54, ${0.55 + wallPulse * 0.45})`;
      ctx.fillRect(wx - 1, 0, 2, H);

      // Impact ripples
      impacts.forEach(im => {
        const r = 6 + im.age * 70;
        ctx.strokeStyle = im.color;
        ctx.globalAlpha = Math.max(0, 1 - im.age * 1.6);
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(wx, im.y, r, Math.PI * 0.5, Math.PI * 1.5);
        ctx.stroke();
        ctx.globalAlpha = 1;
      });

      // Client nodes
      clients.forEach(c => {
        const fill = c.tokens / BUCKET_CAPACITY;
        ctx.fillStyle = '#141011';
        ctx.strokeStyle = 'rgba(255,255,255,0.15)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(clientX(), c.y, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        // Token bucket arc
        ctx.strokeStyle = fill > 0.35 ? '#4edea3' : '#ef233c';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(clientX(), c.y, 11, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * fill);
        ctx.stroke();
      });

      // API nodes
      API_ROUTES.forEach((_, i) => {
        const y = apiY(i);
        ctx.fillStyle = '#0e0b0c';
        ctx.strokeStyle = 'rgba(78,222,163,0.45)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(apiX() - 9, y - 9, 18, 18, 4);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#4edea3';
        ctx.fillRect(apiX() - 3, y - 3, 6, 6);
      });

      // Packets
      packets.forEach(p => {
        const color = p.passed ? '#4edea3' : COLORS[p.kind];
        ctx.shadowColor = color;
        ctx.shadowBlur = 10;
        ctx.fillStyle = color;
        ctx.beginPath();
        if (p.kind === 'bot' && !p.passed) {
          ctx.rect(p.x - 3, p.y - 3, 6, 6);
        } else {
          ctx.arc(p.x, p.y, p.kind === 'flood' ? 2.5 : 3, 0, Math.PI * 2);
        }
        ctx.fill();
        // Trail
        const trail = ctx.createLinearGradient(p.x - 28, p.y, p.x, p.y);
        trail.addColorStop(0, 'rgba(0,0,0,0)');
        trail.addColorStop(1, color);
        ctx.strokeStyle = trail;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(p.x - 28, p.y);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
        ctx.shadowBlur = 0;
      });

      // Sparks
      sparks.forEach(s => {
        ctx.globalAlpha = Math.max(0, s.life);
        ctx.fillStyle = s.color;
        ctx.fillRect(s.x, s.y, 2, 2);
      });
      ctx.globalAlpha = 1;
    };

    const update = (dt: number) => {
      const wx = wallX();

      // Refill buckets
      clients.forEach(c => (c.tokens = Math.min(BUCKET_CAPACITY, c.tokens + REFILL_PER_SEC * dt)));

      // Normal traffic
      spawnTimer -= dt;
      if (spawnTimer <= 0) {
        spawnTimer = 0.18 + Math.random() * 0.25;
        const idx = Math.floor(Math.random() * clients.length);
        fire(idx, Math.random() < 0.18 ? 'bot' : 'human');
      }

      // Periodic flood from a single client to show the bucket draining
      floodTimer -= dt;
      if (floodTimer <= 0) {
        floodTimer = 3.5 + Math.random() * 2.5;
        const idx = Math.floor(Math.random() * clients.length);
        for (let i = 0; i < 10; i++) {
          setTimeout(() => fire(idx, 'flood'), i * 70);
        }
      }

      for (let i = packets.length - 1; i >= 0; i--) {
        const p = packets[i];
        p.x += p.speed * dt;

        if (!p.passed && p.x >= wx) {
          if (p.blocked) {
            shatter(wx, p.y, COLORS[p.kind]);
            packets.splice(i, 1);
            continue;
          }
          p.passed = true;
        }

        if (p.passed) {
          const prog = Math.min(1, (p.x - wx) / (apiX() - wx));
          const ease = prog * prog * (3 - 2 * prog);
          p.y = p.startY + (p.apiY - p.startY) * ease;
        }

        if (p.x >= apiX()) packets.splice(i, 1);
      }

      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i];
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.vy += 260 * dt;
        s.life -= dt * 1.6;
        if (s.life <= 0) sparks.splice(i, 1);
      }

      for (let i = impacts.length - 1; i >= 0; i--) {
        impacts[i].age += dt;
        if (impacts[i].age > 0.7) impacts.splice(i, 1);
      }

      wallPulse = Math.max(0, wallPulse - dt * 2.5);
    };

    resize();
    draw(0);
    const ro = new ResizeObserver(() => {
      resize();
      draw(performance.now() / 1000);
    });
    ro.observe(wrap);

    if (reducedMotion) {
      return () => {
        disposed = true;
        ro.disconnect();
      };
    }

    let statsTimer = 0;
    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      update(dt);
      draw(now / 1000);
      statsTimer += dt;
      if (statsTimer > 0.4) {
        statsTimer = 0;
        setStats({ ...statsRef.current });
      }
      frame = requestAnimationFrame(loop);
    };

    // Only animate while on screen
    let running = false;
    const io = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting && !running) {
        running = true;
        last = performance.now();
        frame = requestAnimationFrame(loop);
      } else if (!entry.isIntersecting && running) {
        running = false;
        cancelAnimationFrame(frame);
      }
    });
    io.observe(wrap);

    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      ro.disconnect();
      io.disconnect();
    };
  }, [reducedMotion]);

  return (
    <div className={`relative flex flex-col bg-[#060505]/85 backdrop-blur-md border border-white/[0.12] overflow-hidden chamfer ${className}`}>
      {/* Header strip */}
      <div className="flex items-center justify-between px-4 py-2.5 border-b border-white/[0.06] bg-black/40 font-mono text-[10px] uppercase tracking-[0.18em]">
        <span className="flex items-center gap-2 text-[#8f8a85]">
          <span className="inline-block h-2 w-2 bg-[#ef233c] flicker" />
          Live edge simulation
        </span>
        <span className="text-[#77716c] hidden sm:inline">each client: {BUCKET_CAPACITY} at once, then {REFILL_PER_SEC}/s</span>
      </div>

      {/* Lane labels */}
      <div className="relative">
        <div className="absolute top-2 left-0 right-0 flex justify-between px-3 font-mono text-[9px] uppercase tracking-[0.2em] text-[#77716c] z-10 pointer-events-none">
          <span>Clients</span>
          <span className="text-[#ff5a36] -translate-x-[18%]">Limitzz</span>
          <span className="text-[#4edea3]">Your APIs</span>
        </div>
        <div ref={wrapRef} className="relative h-64 sm:h-72 w-full">
          <canvas ref={canvasRef} className="absolute inset-0" aria-label="Animated visualization of requests being filtered by Limitzz" role="img" />
        </div>
      </div>

      {/* Counters */}
      <div className="grid grid-cols-3 border-t border-white/[0.06] divide-x divide-white/[0.06] font-mono">
        <div className="px-3 py-2.5">
          <div className="text-[9px] uppercase tracking-widest text-[#77716c]">200 Allowed</div>
          <div className="text-lg font-semibold text-[#4edea3] tabular-nums">{stats.allowed.toLocaleString()}</div>
        </div>
        <div className="px-3 py-2.5">
          <div className="text-[9px] uppercase tracking-widest text-[#77716c]">429 Limited</div>
          <div className="text-lg font-semibold text-[#ef233c] tabular-nums">{stats.limited.toLocaleString()}</div>
        </div>
        <div className="px-3 py-2.5">
          <div className="text-[9px] uppercase tracking-widest text-[#77716c]">403 Bots</div>
          <div className="text-lg font-semibold text-[#ff5a36] tabular-nums">{stats.bots.toLocaleString()}</div>
        </div>
      </div>

      {/* Event log */}
      <ul className="border-t border-white/[0.06] bg-black/50 px-3 py-2 h-[104px] overflow-hidden font-mono text-[10.5px] space-y-1">
        {events.map(evt => (
          <li key={evt.id} className="flex items-center gap-2 animate-in fade-in slide-in-from-top-2 duration-300 truncate">
            <span
              className={`px-1.5 text-[9.5px] font-bold ${
                evt.status === 200
                  ? 'bg-[#4edea3]/15 text-[#4edea3]'
                  : evt.status === 429
                  ? 'bg-[#ef233c]/15 text-[#ef233c]'
                  : 'bg-[#ff5a36]/15 text-[#ff5a36]'
              }`}
            >
              {evt.status}
            </span>
            <span className="text-[#77716c]">{evt.ip}</span>
            <span className="text-[#8f8a85] truncate">{evt.reason}</span>
          </li>
        ))}
        {events.length === 0 && <li className="text-[#77716c] caret">awaiting traffic</li>}
      </ul>
    </div>
  );
};
