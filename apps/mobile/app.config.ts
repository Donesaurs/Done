import type { ConfigContext, ExpoConfig } from "expo/config";
import type { WithAndroidWidgetsParams } from "react-native-android-widget";

const widgets: WithAndroidWidgetsParams = {
  widgets: [
    {
      name: "Water",
      label: "Done. water",
      description: "Log a glass of water with one tap",
      minWidth: "180dp",
      minHeight: "110dp",
      targetCellWidth: 3,
      targetCellHeight: 2,
      previewImage: "./assets/widget-preview/water.png",
      updatePeriodMillis: 1800000,
    },
  ],
};

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: "Done.",
  slug: "done",
  scheme: "done",
  version: "0.1.0",
  orientation: "portrait",
  icon: "./assets/icon.png",
  userInterfaceStyle: "automatic",
  android: {
    package: "dev.donesaurs.done",
    adaptiveIcon: {
      backgroundColor: "#0e251d",
      foregroundImage: "./assets/android-icon-foreground.png",
      backgroundImage: "./assets/android-icon-background.png",
      monochromeImage: "./assets/android-icon-monochrome.png",
    },
    predictiveBackGestureEnabled: false,
  },
  plugins: [["react-native-android-widget", widgets], "expo-font"],
});
