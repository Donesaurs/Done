import type { TodayHabits } from "@done/contracts";
import { formatAmount, habits, progress } from "@done/core";
import type { WidgetTaskHandlerProps } from "react-native-android-widget";
import { client } from "../client";
import { WaterWidget } from "./WaterWidget";

export function waterWidgetFor(today: TodayHabits | null, state: "ok" | "offline") {
  const water = today?.totals.find((t) => t.habit === "water");
  return (
    <WaterWidget
      total={formatAmount("water", water?.total ?? 0)}
      goal={formatAmount("water", habits.water.goal)}
      percent={water ? progress(water) : 0}
      state={state}
    />
  );
}

async function render(props: WidgetTaskHandlerProps, load: () => Promise<TodayHabits>) {
  try {
    props.renderWidget(waterWidgetFor(await load(), "ok"));
  } catch {
    props.renderWidget(waterWidgetFor(null, "offline"));
  }
}

export async function widgetTaskHandler(props: WidgetTaskHandlerProps) {
  if (props.widgetInfo.widgetName !== "Water") return;
  switch (props.widgetAction) {
    case "WIDGET_ADDED":
    case "WIDGET_UPDATE":
    case "WIDGET_RESIZED":
      await render(props, client.today);
      break;
    case "WIDGET_CLICK":
      if (props.clickAction === "LOG_WATER") {
        await render(props, async () => (await client.log({ habit: "water", amount: 250, source: "mobile-widget" })).today);
      }
      break;
    default:
      break;
  }
}
