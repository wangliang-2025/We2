"use client";

import { useEffect, useRef } from "react";

export type CelebrationPreset = "confetti" | "hearts" | "gold";

const EVENT_NAME = "we2:celebrate";

export function fireCelebration(preset: CelebrationPreset = "confetti") {
  if (typeof window === "undefined") return;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  window.dispatchEvent(new CustomEvent(EVENT_NAME, { detail: { preset } }));
}

type Particle = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  rotation: number;
  vr: number;
  color: string;
  shape: "ribbon" | "heart" | "circle";
  alpha: number;
  life: number;
  maxLife: number;
};

const PALETTES: Record<CelebrationPreset, string[]> = {
  confetti: ["#ff8fa3", "#f472b6", "#c084fc", "#60a5fa", "#34d399", "#fbbf24"],
  hearts: ["#fb7185", "#f43f5e", "#ff8fa3", "#f472b6", "#e879f9", "#fda4af"],
  gold: ["#fbbf24", "#f59e0b", "#fcd34d", "#fb7185", "#34d399", "#fde68a"],
};

function drawHeart(ctx: CanvasRenderingContext2D, size: number) {
  const s = size * 0.55;
  ctx.beginPath();
  ctx.moveTo(0, s * 0.35);
  ctx.bezierCurveTo(-s, -s * 0.45, -s * 1.1, s * 0.9, 0, s * 1.45);
  ctx.bezierCurveTo(s * 1.1, s * 0.9, s, -s * 0.45, 0, s * 0.35);
  ctx.closePath();
  ctx.fill();
}

export function CelebrationCanvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let particles: Particle[] = [];
    let rafId = 0;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = window.innerWidth * dpr;
      canvas.height = window.innerHeight * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const spawn = (preset: CelebrationPreset) => {
      resize();
      const colors = PALETTES[preset];
      const w = window.innerWidth;
      const h = window.innerHeight;
      const count = preset === "hearts" ? 42 : 64;
      const origins = [
        { x: w * 0.25, y: h * 0.65 },
        { x: w * 0.5, y: h * 0.55 },
        { x: w * 0.75, y: h * 0.65 },
      ];

      for (let i = 0; i < count; i++) {
        const origin = origins[i % origins.length];
        const angle = -Math.PI / 2 + (Math.random() - 0.5) * 1.4;
        const speed = 5 + Math.random() * 8.5;
        const shape: Particle["shape"] =
          preset === "hearts"
            ? i % 3 === 0
              ? "circle"
              : "heart"
            : i % 5 === 0
              ? "heart"
              : i % 3 === 0
                ? "circle"
                : "ribbon";
        particles.push({
          x: origin.x + (Math.random() - 0.5) * 40,
          y: origin.y + (Math.random() - 0.5) * 20,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 2,
          size: shape === "heart" ? 9 + Math.random() * 6 : 6 + Math.random() * 5,
          rotation: Math.random() * Math.PI * 2,
          vr: (Math.random() - 0.5) * 0.22,
          color: colors[i % colors.length],
          shape,
          alpha: 1,
          life: 0,
          maxLife: 85 + Math.random() * 45,
        });
      }

      if (!rafId) loop();
    };

    const loop = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      ctx.clearRect(0, 0, w, h);

      const next: Particle[] = [];
      for (const p of particles) {
        p.life += 1;
        if (p.life >= p.maxLife) continue;
        p.x += p.vx;
        p.y += p.vy;
        p.vx *= 0.985;
        p.vy += 0.16; // soft gravity
        p.rotation += p.vr;
        const fadeStart = p.maxLife * 0.65;
        p.alpha = p.life > fadeStart ? Math.max(0, 1 - (p.life - fadeStart) / (p.maxLife - fadeStart)) : 1;

        ctx.save();
        ctx.globalAlpha = p.alpha;
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotation);
        ctx.fillStyle = p.color;

        if (p.shape === "heart") {
          drawHeart(ctx, p.size);
        } else if (p.shape === "circle") {
          ctx.beginPath();
          ctx.arc(0, 0, p.size * 0.36, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillRect(-p.size * 0.5, -p.size * 0.26, p.size, p.size * 0.52);
        }
        ctx.restore();
        next.push(p);
      }

      particles = next;
      if (particles.length > 0) {
        rafId = requestAnimationFrame(loop);
      } else {
        ctx.clearRect(0, 0, w, h);
        rafId = 0;
      }
    };

    const onCelebrate = (ev: Event) => {
      const preset = (ev as CustomEvent<{ preset?: CelebrationPreset }>).detail?.preset ?? "confetti";
      spawn(preset);
    };

    window.addEventListener(EVENT_NAME, onCelebrate);
    window.addEventListener("resize", resize);
    return () => {
      window.removeEventListener(EVENT_NAME, onCelebrate);
      window.removeEventListener("resize", resize);
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="fixed inset-0 pointer-events-none z-[80] w-screen h-screen"
    />
  );
}
