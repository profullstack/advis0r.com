import { useRouter } from "expo-router";
import { FlatList, Pressable, Text, View } from "react-native";

import { colors } from "../../src/theme";
import { Loading, styles } from "../../src/ui";
import { useWatchlist } from "../../src/watchlist";

export default function WatchlistScreen() {
  const router = useRouter();
  const { items, ready, remove } = useWatchlist();

  if (!ready) return <Loading />;

  return (
    <View style={styles.screen}>
      <FlatList
        data={items}
        keyExtractor={(i) => `${i.kind}:${i.symbol}`}
        ListHeaderComponent={
          <Text style={[styles.small, { padding: 16 }]}>Saved on this device only. No account needed.</Text>
        }
        ListEmptyComponent={
          <Text style={[styles.dim, { padding: 24 }]}>
            Nothing saved yet. Tap ☆ on a stock or crypto pair to add it here.
          </Text>
        }
        renderItem={({ item }) => (
          <Pressable
            onPress={() =>
              item.kind === "stock"
                ? router.push({ pathname: "/stock/[symbol]", params: { symbol: item.symbol } })
                : router.push({ pathname: "/crypto/[slug]", params: { slug: item.symbol.replace("/", "-") } })
            }
            style={({ pressed }) => [styles.listRow, pressed ? { backgroundColor: colors.panel } : null]}
          >
            <View style={{ flex: 1 }}>
              <Text style={styles.sym}>{item.symbol}</Text>
              <Text style={styles.small} numberOfLines={1}>
                {item.kind === "crypto" ? "Crypto" : "Stock"}
                {item.name ? ` · ${item.name}` : ""}
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Remove ${item.symbol}`}
              hitSlop={12}
              onPress={() => remove(item.kind, item.symbol)}
            >
              <Text style={{ color: colors.dim, fontSize: 18 }}>✕</Text>
            </Pressable>
          </Pressable>
        )}
      />
    </View>
  );
}
