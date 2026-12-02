import type { ReactNode } from "react";
import { ActivityIndicator, Linking, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import Svg, { Path } from "react-native-svg";

import { colors, space } from "./theme";

export const DISCLAIMER = "Research aid, not financial advice.";

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function SectionTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <View style={styles.sectionRow}>
      <Text style={styles.sectionTitle}>{children}</Text>
      {right}
    </View>
  );
}

export function Stat({ label, value, tone }: { label: string; value: string; tone?: keyof typeof colors }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={[styles.statValue, tone ? { color: colors[tone] } : null]}>{value}</Text>
    </View>
  );
}

export function Chip({ text, tone = "dim" }: { text: string; tone?: "pos" | "neg" | "warn" | "dim" | "accent" }) {
  const c = colors[tone];
  return (
    <View style={[styles.chip, { borderColor: c }]}>
      <Text style={[styles.chipText, { color: tone === "dim" ? colors.text : c }]}>{text}</Text>
    </View>
  );
}

export function Badge({ text, tone = "accent2" }: { text: string; tone?: keyof typeof colors }) {
  return (
    <View style={[styles.badge, { backgroundColor: colors[tone] + "22", borderColor: colors[tone] }]}>
      <Text style={[styles.badgeText, { color: colors[tone] }]}>{text}</Text>
    </View>
  );
}

export function Disclaimer({ detail }: { detail?: string }) {
  return (
    <View style={styles.disclaimer} accessibilityRole="text">
      <Text style={styles.disclaimerHead}>{DISCLAIMER}</Text>
      {detail ? <Text style={styles.disclaimerBody}>{detail.replace(/\s*\n\s*/g, " ")}</Text> : null}
    </View>
  );
}

export function Loading({ label }: { label?: string }) {
  return (
    <View style={styles.center}>
      <ActivityIndicator color={colors.accent} size="large" />
      {label ? <Text style={styles.dim}>{label}</Text> : null}
    </View>
  );
}

export function ErrorView({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <View style={styles.center}>
      <Text style={[styles.dim, { color: colors.neg }]}>{message}</Text>
      {onRetry ? <Button title="Try again" onPress={onRetry} /> : null}
    </View>
  );
}

export function Button({ title, onPress, kind = "primary" }: { title: string; onPress: () => void; kind?: "primary" | "ghost" }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        kind === "ghost" ? styles.buttonGhost : null,
        pressed ? { opacity: 0.7 } : null,
      ]}
    >
      <Text style={[styles.buttonText, kind === "ghost" ? { color: colors.accent2 } : null]}>{title}</Text>
    </Pressable>
  );
}

export function ExternalLink({ url, children }: { url: string; children: ReactNode }) {
  return (
    <Pressable accessibilityRole="link" onPress={() => Linking.openURL(url).catch(() => {})}>
      {({ pressed }) => <Text style={[styles.link, pressed ? { opacity: 0.6 } : null]}>{children}</Text>}
    </Pressable>
  );
}

/** Minimal close-price line: no axes, just the shape of the move. */
export function Sparkline({ values, width, height = 90 }: { values: number[]; width: number; height?: number }) {
  const pts = values.filter((v) => Number.isFinite(v));
  if (pts.length < 2 || width <= 0) return null;
  const min = Math.min(...pts);
  const max = Math.max(...pts);
  const span = max - min || 1;
  const pad = 4;
  const step = (width - pad * 2) / (pts.length - 1);
  const d = pts
    .map((v, i) => {
      const x = pad + i * step;
      const y = pad + (height - pad * 2) * (1 - (v - min) / span);
      return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  const up = pts[pts.length - 1]! >= pts[0]!;
  return (
    <Svg width={width} height={height} accessibilityLabel={`Price ${up ? "up" : "down"} over the period`}>
      <Path d={d} stroke={up ? colors.pos : colors.neg} strokeWidth={2} fill="none" strokeLinejoin="round" />
    </Svg>
  );
}

export const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: space.lg, gap: space.md, paddingBottom: space.xl * 2 },
  card: {
    backgroundColor: colors.panel,
    borderColor: colors.line,
    borderWidth: 1,
    borderRadius: 12,
    padding: space.lg,
    gap: space.sm,
  },
  sectionRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.sm },
  sectionTitle: { color: colors.text, fontSize: 16, fontWeight: "700" },
  h1: { color: colors.text, fontSize: 26, fontWeight: "800" },
  h2: { color: colors.text, fontSize: 18, fontWeight: "700" },
  body: { color: colors.text, fontSize: 15, lineHeight: 22 },
  dim: { color: colors.dim, fontSize: 13, textAlign: "center" },
  small: { color: colors.dim, fontSize: 12 },
  row: { flexDirection: "row", alignItems: "center", gap: space.sm },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  stat: { minWidth: 90, flexGrow: 1 },
  statLabel: { color: colors.dim, fontSize: 12, textTransform: "uppercase", letterSpacing: 0.5 },
  statValue: { color: colors.text, fontSize: 20, fontWeight: "700", marginTop: 2 },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4, maxWidth: "100%" },
  chipText: { fontSize: 13 },
  badge: { borderWidth: 1, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 2, alignSelf: "flex-start" },
  badgeText: { fontSize: 12, fontWeight: "700" },
  disclaimer: {
    borderColor: colors.warn,
    borderWidth: 1,
    borderRadius: 10,
    padding: space.md,
    backgroundColor: colors.warn + "14",
    gap: 4,
  },
  disclaimerHead: { color: colors.warn, fontWeight: "700", fontSize: 14 },
  disclaimerBody: { color: colors.dim, fontSize: 12, lineHeight: 17 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: space.xl, gap: space.md },
  button: { backgroundColor: colors.accent, borderRadius: 10, paddingVertical: 10, paddingHorizontal: 16, alignItems: "center" },
  buttonGhost: { backgroundColor: "transparent", borderWidth: 1, borderColor: colors.accent2 },
  buttonText: { color: "#04120d", fontWeight: "700", fontSize: 15 },
  link: { color: colors.accent2, fontSize: 14, fontWeight: "600" },
  input: {
    backgroundColor: colors.panel2,
    borderColor: colors.line,
    borderWidth: 1,
    borderRadius: 10,
    color: colors.text,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 16,
  },
  listRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingVertical: space.md,
    paddingHorizontal: space.lg,
    borderBottomColor: colors.line,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  sym: { color: colors.accent, fontWeight: "800", fontSize: 16 },
  score: { fontSize: 20, fontWeight: "800", minWidth: 44, textAlign: "right" },
});
