import primitives from "./primitives.tokens.json" with { type: "json" };
import darkTheme from "./theme.dark.tokens.json" with { type: "json" };
import lightTheme from "./theme.light.tokens.json" with { type: "json" };

type TokenNode = { $value?: unknown; $type?: string; [key: string]: unknown };

function lookup(tree: TokenNode, path: string): TokenNode {
  return path.split(".").reduce<TokenNode>((node, key) => node[key] as TokenNode, tree);
}

function resolveColor(ref: string): string {
  const match = ref.match(/^\{(.+)\}$/);
  if (!match) return ref;
  const node = lookup(primitives as TokenNode, match[1]!);
  return resolveColor(String(node.$value));
}

function flattenTheme(theme: { theme: Record<string, Record<string, { $value: string }>> }) {
  const out: Record<string, string> = {};
  for (const [group, roles] of Object.entries(theme.theme)) {
    for (const [role, token] of Object.entries(roles)) out[`${group}.${role}`] = resolveColor(token.$value);
  }
  return out;
}

export const forest = {
  dark: flattenTheme(darkTheme),
  light: flattenTheme(lightTheme),
};

function dimensions(group: Record<string, { $value: { value: number } }>) {
  return Object.fromEntries(Object.entries(group).map(([key, token]) => [key, token.$value.value])) as Record<string, number>;
}

export const space = dimensions(primitives.space);
export const radius = dimensions(primitives.radius);
export const size = dimensions(primitives.size);
export const duration = Object.fromEntries(
  Object.entries(primitives.duration).map(([key, token]) => [key, token.$value.value]),
) as Record<keyof typeof primitives.duration, number>;
export const easing = Object.fromEntries(
  Object.entries(primitives.easing).map(([key, token]) => [key, token.$value]),
) as Record<keyof typeof primitives.easing, number[]>;
export const fontFamily = {
  display: primitives.font.family.display.$value,
  body: primitives.font.family.body.$value,
  mono: primitives.font.family.mono.$value,
};
