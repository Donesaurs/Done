import { Figtree_400Regular, Figtree_600SemiBold } from "@expo-google-fonts/figtree";
import { Fredoka_600SemiBold } from "@expo-google-fonts/fredoka";
import type { HabitId, TodayHabits } from "@done/contracts";
import { formatAmount, habits, progress, resolveTheme, type ThemeRoles } from "@done/core";
import { radius, space } from "@done/tokens";
import { useFonts } from "expo-font";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useRef, useState } from "react";
import { Animated, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View, useColorScheme } from "react-native";
import { requestWidgetUpdate } from "react-native-android-widget";
import { client, serverUrl } from "./src/client";
import { HabitRing } from "./src/HabitRing";
import { waterWidgetFor } from "./src/widget/task-handler";

const mascot = require("./src/mascot.png");

const habitColor = (theme: ThemeRoles, habit: HabitId) => theme[habit];

function greeting(date: Date) {
  const h = date.getHours();
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

export default function App() {
  const [fontsLoaded] = useFonts({ Figtree_400Regular, Figtree_600SemiBold, Fredoka_600SemiBold });
  const scheme = useColorScheme() === "light" ? "light" : "dark";
  const theme = resolveTheme({ preset: "forest" }, scheme);
  const [data, setData] = useState<TodayHabits | null>(null);
  const [error, setError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [toast, setToast] = useState<{ text: string; undo?: () => void } | null>(null);
  const toastAnim = useRef(new Animated.Value(0)).current;
  const hop = useRef(new Animated.Value(0)).current;
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const syncWidget = useCallback((today: TodayHabits) => {
    if (Platform.OS !== "android") return;
    void requestWidgetUpdate({ widgetName: "Water", renderWidget: () => waterWidgetFor(today, "ok") }).catch(() => {});
  }, []);

  const load = useCallback(async () => {
    try {
      const today = await client.today();
      setData(today);
      setError("");
      syncWidget(today);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [syncWidget]);

  useEffect(() => {
    void load();
  }, [load]);

  const showToast = useCallback(
    (text: string, undo?: () => void) => {
      clearTimeout(toastTimer.current);
      setToast({ text, undo });
      Animated.timing(toastAnim, { toValue: 1, duration: 240, useNativeDriver: true }).start();
      toastTimer.current = setTimeout(() => {
        Animated.timing(toastAnim, { toValue: 0, duration: 240, useNativeDriver: true }).start(() => setToast(null));
      }, 3500);
    },
    [toastAnim],
  );

  const log = useCallback(
    async (habit: HabitId, amount: number) => {
      try {
        const result = await client.log({ habit, amount, source: "mobile" });
        setData(result.today);
        syncWidget(result.today);
        Animated.sequence([
          Animated.timing(hop, { toValue: 1, duration: 120, useNativeDriver: true }),
          Animated.spring(hop, { toValue: 0, useNativeDriver: true, friction: 4 }),
        ]).start();
        const total = result.today.totals.find((t) => t.habit === habit)!;
        showToast(`${habits[habit].label} +${formatAmount(habit, amount)} · ${formatAmount(habit, total.total)}`, async () => {
          const today = await client.undo(result.entry.id);
          setData(today);
          syncWidget(today);
        });
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
        showToast("Couldn't reach the Done server");
      }
    },
    [hop, showToast, syncWidget],
  );

  if (!fontsLoaded) return <View style={{ flex: 1, backgroundColor: theme.canvas }} />;

  const s = makeStyles(theme);
  const water = data?.totals.find((t) => t.habit === "water");
  const others = data?.totals.filter((t) => t.habit !== "water") ?? [];
  const now = new Date();

  return (
    <View style={s.root}>
      <StatusBar style={scheme === "dark" ? "light" : "dark"} />
      <ScrollView
        contentContainerStyle={s.scroll}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            tintColor={theme.accentFill}
            colors={[theme.accentFill]}
            onRefresh={async () => {
              setRefreshing(true);
              await load();
              setRefreshing(false);
            }}
          />
        }
      >
        <View style={s.top}>
          <Animated.Image
            source={mascot}
            style={[s.avatar, { transform: [{ translateY: hop.interpolate({ inputRange: [0, 1], outputRange: [0, -8] }) }] }]}
          />
          <View>
            <Text style={s.date}>{now.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}</Text>
            <Text style={s.h1}>{greeting(now)}</Text>
          </View>
        </View>

        {!!error && (
          <View style={s.card}>
            <Text style={s.cardTitle}>Can't reach the Done server</Text>
            <Text style={s.muted}>
              {serverUrl} · {error}
            </Text>
          </View>
        )}

        <View style={s.card}>
          <View style={s.cardHead}>
            <Text style={s.cardTitle}>Water</Text>
            <Text style={s.muted}>Goal {formatAmount("water", habits.water.goal)}</Text>
          </View>
          <View style={s.waterRow}>
            <HabitRing big color={theme.water} theme={theme} size={150} stroke={14} value={water ? progress(water) : 0} label={formatAmount("water", water?.total ?? 0)} />
            <View style={s.waterActions}>
              <Pressable accessibilityRole="button" style={({ pressed }) => [s.primary, pressed && s.pressed]} onPress={() => log("water", 250)}>
                <Text style={s.primaryText}>+250 ml</Text>
              </Pressable>
              <Pressable accessibilityRole="button" style={({ pressed }) => [s.secondary, pressed && s.pressed]} onPress={() => log("water", 500)}>
                <Text style={s.secondaryText}>+500 ml</Text>
              </Pressable>
            </View>
          </View>
        </View>

        <View style={s.card}>
          <View style={s.cardHead}>
            <Text style={s.cardTitle}>Habits</Text>
            <Text style={s.muted}>tap to log</Text>
          </View>
          <View style={s.smallRow}>
            {others.map((t) => (
              <Pressable key={t.habit} accessibilityRole="button" style={({ pressed }) => [s.small, pressed && s.pressed]} onPress={() => log(t.habit, habits[t.habit].step)}>
                <HabitRing color={habitColor(theme, t.habit)} theme={theme} size={64} stroke={7} value={progress(t)} label={formatAmount(t.habit, t.total)} />
                <Text style={s.smallLabel}>{habits[t.habit].label}</Text>
              </Pressable>
            ))}
          </View>
        </View>

        <View style={s.card}>
          <View style={s.cardHead}>
            <Text style={s.cardTitle}>Today's log</Text>
            <Text style={s.muted}>{data?.entries.length ?? 0} entries</Text>
          </View>
          {data?.entries.length === 0 && <Text style={s.muted}>Nothing logged yet. Add the widget to log water from your home screen.</Text>}
          {data?.entries.map((entry) => (
            <View key={entry.id} style={s.entry}>
              <View style={[s.dot, { backgroundColor: habitColor(theme, entry.habit) }]} />
              <Text style={s.entryText}>
                {habits[entry.habit].label} +{formatAmount(entry.habit, entry.amount)}
              </Text>
              <Text style={s.muted}>{new Date(entry.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</Text>
            </View>
          ))}
        </View>
      </ScrollView>

      {toast && (
        <Animated.View
          style={[s.toast, { opacity: toastAnim, transform: [{ translateY: toastAnim.interpolate({ inputRange: [0, 1], outputRange: [16, 0] }) }] }]}
        >
          <Text style={s.toastText}>{toast.text}</Text>
          {toast.undo && (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                toast.undo?.();
                setToast(null);
              }}
            >
              <Text style={s.undo}>Undo</Text>
            </Pressable>
          )}
        </Animated.View>
      )}
    </View>
  );
}

function makeStyles(t: ThemeRoles) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: t.canvas },
    scroll: { padding: space["4"], paddingTop: 56, gap: space["3"], paddingBottom: 96 },
    top: { flexDirection: "row", alignItems: "center", gap: space["3"], marginBottom: space["2"] },
    avatar: { width: 52, height: 52, borderRadius: 16 },
    date: { color: t.textMuted, fontFamily: "Figtree_400Regular", fontSize: 13 },
    h1: { color: t.textPrimary, fontFamily: "Fredoka_600SemiBold", fontSize: 26 },
    card: { backgroundColor: t.surface, borderColor: t.borderSubtle, borderWidth: 1, borderRadius: radius.lg, padding: space["4"], gap: space["3"] },
    cardHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline" },
    cardTitle: { color: t.textPrimary, fontFamily: "Fredoka_600SemiBold", fontSize: 18 },
    muted: { color: t.textMuted, fontFamily: "Figtree_400Regular", fontSize: 13 },
    waterRow: { flexDirection: "row", alignItems: "center", gap: space["5"] },
    waterActions: { flex: 1, gap: space["2"] },
    primary: { backgroundColor: t.accentFill, borderRadius: radius.pill, paddingVertical: 14, alignItems: "center" },
    primaryText: { color: t.onAccent, fontFamily: "Figtree_600SemiBold", fontSize: 16 },
    secondary: { backgroundColor: t.raised, borderColor: t.borderStrong, borderWidth: 1, borderRadius: radius.pill, paddingVertical: 12, alignItems: "center" },
    secondaryText: { color: t.textPrimary, fontFamily: "Figtree_600SemiBold", fontSize: 14 },
    pressed: { transform: [{ scale: 0.97 }], opacity: 0.9 },
    smallRow: { flexDirection: "row", justifyContent: "space-around" },
    small: { alignItems: "center", gap: space["1"], padding: space["2"], borderRadius: radius.md },
    smallLabel: { color: t.textSecondary, fontFamily: "Figtree_600SemiBold", fontSize: 12 },
    entry: { flexDirection: "row", alignItems: "center", gap: space["3"], paddingVertical: space["2"], borderTopWidth: 1, borderTopColor: t.borderSubtle },
    dot: { width: 10, height: 10, borderRadius: 5 },
    entryText: { flex: 1, color: t.textPrimary, fontFamily: "Figtree_600SemiBold", fontSize: 14 },
    toast: { position: "absolute", left: space["4"], right: space["4"], bottom: space["6"], backgroundColor: t.textPrimary, borderRadius: radius.pill, paddingVertical: 12, paddingHorizontal: space["5"], flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
    toastText: { color: t.canvas, fontFamily: "Figtree_600SemiBold", fontSize: 14 },
    undo: { color: t.celebrate, fontFamily: "Figtree_600SemiBold", fontSize: 14 },
  });
}
