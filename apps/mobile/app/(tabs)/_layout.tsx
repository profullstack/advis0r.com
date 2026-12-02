import { Tabs } from "expo-router/js-tabs";
import { Text, type ColorValue } from "react-native";

import { colors } from "../../src/theme";

// Text glyphs instead of an icon font keep the bundle free of @expo/vector-icons.
const glyph = (g: string) =>
  function TabIcon({ color }: { color: ColorValue }) {
    return <Text style={{ color, fontSize: 18 }}>{g}</Text>;
  };

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: colors.panel },
        headerTintColor: colors.text,
        headerTitleStyle: { fontWeight: "700" },
        tabBarStyle: { backgroundColor: colors.panel, borderTopColor: colors.line },
        tabBarActiveTintColor: colors.accent,
        tabBarInactiveTintColor: colors.dim,
        sceneStyle: { backgroundColor: colors.bg },
      }}
    >
      <Tabs.Screen name="index" options={{ title: "Discover", tabBarIcon: glyph("◆") }} />
      <Tabs.Screen name="search" options={{ title: "Search", tabBarIcon: glyph("⌕") }} />
      <Tabs.Screen name="crypto" options={{ title: "Crypto", tabBarIcon: glyph("₿") }} />
      <Tabs.Screen name="watchlist" options={{ title: "Watchlist", tabBarIcon: glyph("★") }} />
    </Tabs>
  );
}
