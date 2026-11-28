import { useMemo } from "react";
import mascot from "../mascot.png";

function seeded(seed: number) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

export function Hero({ title, subtitle, now }: { title: string; subtitle: string; now: Date }) {
  const hour = now.getHours() + now.getMinutes() / 60;
  const t = Math.min(Math.max((hour - 6) / 14, 0), 1);
  const night = hour < 6 || hour > 20;
  const sunX = 90 + t * 820;
  const sunY = 170 - Math.sin(Math.PI * t) * 120;
  const flowers = useMemo(() => {
    const rnd = seeded(11);
    const colors = ["var(--celebrate)", "var(--sleep)", "var(--move)", "var(--text-primary)", "var(--water)"];
    return Array.from({ length: 46 }, () => ({ x: rnd() * 1000, y: 182 + rnd() * 36, r: 1.6 + rnd() * 2.2, c: colors[Math.floor(rnd() * colors.length)]! }));
  }, []);
  return (
    <header className="hero">
      <svg className="hero-paint" viewBox="0 0 1000 220" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
        <defs>
          <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="var(--sky-a)" />
            <stop offset="1" stopColor="var(--sky-b)" />
          </linearGradient>
          <radialGradient id="glow">
            <stop offset="0" stopColor="var(--celebrate)" stopOpacity="0.45" />
            <stop offset="1" stopColor="var(--celebrate)" stopOpacity="0" />
          </radialGradient>
          <filter id="paint" x="-5%" y="-10%" width="110%" height="120%">
            <feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="2" seed="4" />
            <feDisplacementMap in="SourceGraphic" scale="7" />
          </filter>
        </defs>
        <rect width="1000" height="220" fill="url(#sky)" />
        {!night && <circle className="sun-glow" cx={sunX} cy={sunY} r="120" fill="url(#glow)" />}
        <circle className="sun" cx={night ? 860 : sunX} cy={night ? 52 : sunY} r={night ? 18 : 26} fill={night ? "var(--text-primary)" : "var(--celebrate)"} filter="url(#paint)" />
        <g filter="url(#paint)">
          <path d="M-20 150 C 160 95 300 120 470 140 S 760 96 1020 128 V 230 H -20 Z" fill="var(--hill-far)" />
          <path d="M-20 175 C 140 140 330 150 520 172 S 830 140 1020 158 V 230 H -20 Z" fill="var(--hill-mid)" />
          <path d="M-20 200 C 220 178 420 186 640 196 S 900 182 1020 190 V 230 H -20 Z" fill="var(--hill-near)" />
        </g>
        {flowers.map((f, i) => (
          <ellipse key={i} cx={f.x} cy={f.y} rx={f.r} ry={f.r * 1.5} fill={f.c} opacity="0.85" />
        ))}
      </svg>
      <div className="hero-text">
        <h1>
          {title}
          <i>.</i>
        </h1>
        <p>{subtitle}</p>
      </div>
      <img className="hero-dino" src={mascot} alt="" />
    </header>
  );
}
