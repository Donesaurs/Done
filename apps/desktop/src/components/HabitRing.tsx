import type { HabitId } from "@done/contracts";

type Props = { habit: HabitId; value: number; size: "sm" | "lg"; label: string; detail: string };

const dims = { sm: { box: 72, stroke: 8 }, lg: { box: 188, stroke: 16 } };

export function HabitRing({ habit, value, size, label, detail }: Props) {
  const { box, stroke } = dims[size];
  const r = (box - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <div className={`ring ring-${size}`} role="img" aria-label={`${label}: ${detail}`}>
      <svg viewBox={`0 0 ${box} ${box}`} width={box} height={box}>
        <circle className="ring-track" cx={box / 2} cy={box / 2} r={r} strokeWidth={stroke} fill="none" />
        <circle
          className="ring-bar"
          cx={box / 2}
          cy={box / 2}
          r={r}
          strokeWidth={stroke}
          fill="none"
          stroke={`var(--${habit})`}
          strokeDasharray={c}
          strokeDashoffset={c * (1 - value)}
        />
      </svg>
      <div className="ring-center">
        <span className="ring-value">{detail}</span>
        {size === "lg" && <span className="ring-label">{label}</span>}
      </div>
    </div>
  );
}
