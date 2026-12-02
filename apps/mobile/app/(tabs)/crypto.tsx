import { useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { FlatList, Pressable, RefreshControl, Text, TextInput, View } from "react-native";

import { api, type CryptoAsset } from "../../src/api";
import { colors } from "../../src/theme";
import { Badge, ErrorView, Loading, styles } from "../../src/ui";

export default function CryptoListScreen() {
  const router = useRouter();
  const [assets, setAssets] = useState<CryptoAsset[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState("");

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    setError(null);
    try {
      const res = await api.cryptoAssets();
      setAssets(res.assets ?? []);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const shown = useMemo(() => {
    const f = filter.trim().toLowerCase();
    const list = assets ?? [];
    return f ? list.filter((a) => a.symbol.toLowerCase().includes(f) || a.name.toLowerCase().includes(f)) : list;
  }, [assets, filter]);

  if (error) return <ErrorView message={error} onRetry={() => load()} />;
  if (!assets) return <Loading label="Loading pairs…" />;

  return (
    <View style={styles.screen}>
      <View style={{ padding: 12 }}>
        <TextInput
          style={styles.input}
          placeholder="Filter (bitcoin, ETH)"
          placeholderTextColor={colors.dim}
          value={filter}
          onChangeText={setFilter}
          autoCapitalize="none"
          autoCorrect={false}
        />
      </View>
      <FlatList
        data={shown}
        keyExtractor={(a) => a.slug}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} tintColor={colors.accent} />}
        renderItem={({ item }) => (
          <Pressable
            onPress={() => router.push({ pathname: "/crypto/[slug]", params: { slug: item.slug } })}
            style={({ pressed }) => [styles.listRow, pressed ? { backgroundColor: colors.panel } : null]}
          >
            <View style={{ flex: 1 }}>
              <Text style={styles.sym}>{item.symbol}</Text>
              <Text style={styles.small}>{item.name}</Text>
            </View>
            {item.status !== "live" ? <Badge text={item.status} tone="warn" /> : null}
          </Pressable>
        )}
      />
    </View>
  );
}
