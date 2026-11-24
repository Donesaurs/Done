export type Mode = "dark" | "light";

export type ThemeRoles = {
  canvas: string;
  surface: string;
  raised: string;
  sunken: string;
  borderSubtle: string;
  borderStrong: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  accentFill: string;
  accentText: string;
  onAccent: string;
  accentSoft: string;
  celebrate: string;
  water: string;
  sleep: string;
  meals: string;
  move: string;
};

export type ThemeSeed = { id: string; label: string; hue: number; chroma: number };

export const presets: ThemeSeed[] = [
  { id: "forest", label: "Forest", hue: 160, chroma: 0.13 },
  { id: "ocean", label: "Ocean", hue: 235, chroma: 0.13 },
  { id: "dusk", label: "Dusk", hue: 300, chroma: 0.13 },
  { id: "ember", label: "Ember", hue: 45, chroma: 0.15 },
  { id: "graphite", label: "Graphite", hue: 160, chroma: 0 },
];

const fixed: Record<Mode, Pick<ThemeRoles, "celebrate" | "water" | "sleep" | "meals" | "move">> = {
  dark: { celebrate: "#feb425", water: "#5cc3ee", sleep: "#a596f0", meals: "#f59f5a", move: "#f08a7c" },
  light: { celebrate: "#d99510", water: "#1a7aa6", sleep: "#5f4bc9", meals: "#b85d1c", move: "#b93a2c" },
};

export function oklchToHex(l: number, c: number, h: number) {
  const hr = (h * Math.PI) / 180;
  const a = c * Math.cos(hr);
  const b = c * Math.sin(hr);
  const l_ = l + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = l - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = l - 0.0894841775 * a - 1.291485548 * b;
  const L = l_ ** 3;
  const M = m_ ** 3;
  const S = s_ ** 3;
  const linear = [
    4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S,
    -1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S,
    -0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S,
  ];
  return (
    "#" +
    linear
      .map((v) => {
        const clamped = Math.min(1, Math.max(0, v));
        const srgb = clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * clamped ** (1 / 2.4) - 0.055;
        return Math.round(srgb * 255)
          .toString(16)
          .padStart(2, "0");
      })
      .join("")
  );
}

function luminance(hex: string) {
  const channels = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const [r, g, b] = channels.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

export function generateTheme(seed: Pick<ThemeSeed, "hue" | "chroma">, mode: Mode): ThemeRoles {
  const { hue: h, chroma: c } = seed;
  const k = (l: number, factor: number) => oklchToHex(l, c * factor, h);
  if (mode === "dark") {
    return {
      canvas: k(0.19, 0.3),
      surface: k(0.235, 0.35),
      raised: k(0.285, 0.4),
      sunken: k(0.165, 0.3),
      borderSubtle: k(0.29, 0.35),
      borderStrong: k(0.4, 0.4),
      textPrimary: oklchToHex(0.95, 0.02, 90),
      textSecondary: k(0.8, 0.3),
      textMuted: k(0.7, 0.3),
      accentFill: k(0.76, 1),
      accentText: k(0.86, 0.7),
      onAccent: k(0.2, 0.4),
      accentSoft: k(0.32, 0.45),
      ...fixed.dark,
    };
  }
  return {
    canvas: k(0.975, 0.1),
    surface: "#ffffff",
    raised: "#ffffff",
    sunken: k(0.94, 0.2),
    borderSubtle: k(0.91, 0.2),
    borderStrong: k(0.82, 0.25),
    textPrimary: k(0.22, 0.3),
    textSecondary: k(0.38, 0.4),
    textMuted: k(0.47, 0.35),
    accentFill: k(0.5, 1),
    accentText: k(0.46, 1),
    onAccent: "#ffffff",
    accentSoft: k(0.95, 0.3),
    ...fixed.light,
  };
}

export const textPairs: [keyof ThemeRoles, keyof ThemeRoles][] = [
  ["textPrimary", "surface"],
  ["textSecondary", "surface"],
  ["textMuted", "surface"],
  ["onAccent", "accentFill"],
  ["accentText", "surface"],
];

export function failingPairs(roles: ThemeRoles, minimum = 4.5) {
  return textPairs.filter(([fg, bg]) => contrast(roles[fg], roles[bg]) < minimum).map(([fg, bg]) => `${fg} on ${bg}`);
}

export function forestRoles(dark: Record<string, string>): ThemeRoles {
  return {
    canvas: dark["bg.canvas"]!,
    surface: dark["bg.surface"]!,
    raised: dark["bg.raised"]!,
    sunken: dark["bg.sunken"]!,
    borderSubtle: dark["border.subtle"]!,
    borderStrong: dark["border.strong"]!,
    textPrimary: dark["text.primary"]!,
    textSecondary: dark["text.secondary"]!,
    textMuted: dark["text.muted"]!,
    accentFill: dark["accent.fill"]!,
    accentText: dark["accent.text"]!,
    onAccent: dark["text.on-accent"]!,
    accentSoft: dark["accent.soft"]!,
    celebrate: dark["accent.celebrate"]!,
    water: dark["habit.water"]!,
    sleep: dark["habit.sleep"]!,
    meals: dark["habit.meals"]!,
    move: dark["habit.move"]!,
  };
}
