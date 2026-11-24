"use no memo";
import { forest } from "@done/tokens";
import { FlexWidget, TextWidget, type HexColor } from "react-native-android-widget";

type Props = { total: string; goal: string; percent: number; state: "ok" | "offline" };

const c = forest.dark as Record<string, HexColor>;

export function WaterWidget({ total, goal, percent, state }: Props) {
  const width = Math.max(0, Math.min(100, Math.round(percent * 100)));
  return (
    <FlexWidget
      style={{ height: "match_parent", width: "match_parent", backgroundColor: c["bg.surface"], borderRadius: 24, padding: 14, flexDirection: "column", justifyContent: "space-between" }}
      clickAction="OPEN_APP"
      accessibilityLabel={`Water today ${total} of ${goal}`}
    >
      <FlexWidget style={{ flexDirection: "row", justifyContent: "space-between", width: "match_parent" }}>
        <TextWidget text="Water" style={{ fontSize: 14, color: c["text.secondary"], fontWeight: "600" }} />
        <TextWidget
          text={state === "offline" ? "Offline" : `of ${goal}`}
          style={{ fontSize: 12, color: state === "offline" ? c["status.danger"] : c["text.muted"] }}
        />
      </FlexWidget>
      <TextWidget text={total} style={{ fontSize: 30, color: c["text.primary"], fontWeight: "700" }} />
      <FlexWidget style={{ height: 6, width: "match_parent", backgroundColor: c["bg.raised"], borderRadius: 3, flexDirection: "row" }}>
        <FlexWidget style={{ height: 6, flex: Math.max(width, 1), backgroundColor: c["habit.water"], borderRadius: 3 }} />
        <FlexWidget style={{ height: 6, flex: Math.max(100 - width, 0) }} />
      </FlexWidget>
      <FlexWidget
        clickAction="LOG_WATER"
        style={{ backgroundColor: c["accent.fill"], borderRadius: 999, paddingVertical: 8, width: "match_parent", alignItems: "center" }}
        accessibilityLabel="Log 250 millilitres of water"
      >
        <TextWidget text="+250 ml" style={{ fontSize: 15, color: c["text.on-accent"], fontWeight: "700" }} />
      </FlexWidget>
    </FlexWidget>
  );
}
