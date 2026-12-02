import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { colors } from "../src/theme";
import { WatchlistProvider } from "../src/watchlist";

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <WatchlistProvider>
        <StatusBar style="light" />
        <Stack
          screenOptions={{
            headerStyle: { backgroundColor: colors.panel },
            headerTintColor: colors.text,
            headerTitleStyle: { fontWeight: "700" },
            contentStyle: { backgroundColor: colors.bg },
          }}
        >
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="stock/[symbol]" options={{ title: "Stock" }} />
          <Stack.Screen name="crypto/[slug]" options={{ title: "Crypto" }} />
        </Stack>
      </WatchlistProvider>
    </SafeAreaProvider>
  );
}
