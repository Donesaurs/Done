import { StyleSheet, Text, View } from "react-native";
import Svg, { Circle } from "react-native-svg";
import type { ThemeRoles } from "@done/core";

type Props = { color: string; value: number; size: number; stroke: number; label: string; theme: ThemeRoles; big?: boolean };

export function HabitRing({ color, value, size, stroke, label, theme, big }: Props) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }} accessible accessibilityLabel={label}>
      <Svg width={size} height={size} style={{ transform: [{ rotate: "-90deg" }], position: "absolute" }}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={theme.raised} strokeWidth={stroke} fill="none" />
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={color}
          strokeWidth={stroke}
          fill="none"
          strokeLinecap="round"
          strokeDasharray={`${c} ${c}`}
          strokeDashoffset={c * (1 - value)}
        />
      </Svg>
      <Text style={[styles.value, { color: theme.textPrimary, fontSize: big ? 30 : 13 }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  value: { fontFamily: "Fredoka_600SemiBold", fontVariant: ["tabular-nums"] },
});
