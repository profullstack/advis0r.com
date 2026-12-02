import { useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { FlatList, Pressable, RefreshControl, Text, TextInput, View } from "react-native";

import { api, type DiscoverCandidate } from "../../src/api";
import { fmtPrice, fmtScore, scoreTone } from "../../src/format";
import { colors } from "../../src/theme";
import { ErrorView, Loading, styles } from "../../src/ui";

export default function DiscoverScreen() {
  const router = useRouter();
  const [topic, setTopic] = useState("");
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<DiscoverCandidate[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async (t: string, isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setRows(null);
    setError(null);
    try {
      const res = await api.discover(t || undefined, 25);
      setRows(res.candidates ?? []);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    load(query);
  }, [load, query]);

  return (
    <View style={styles.screen}>
      <View style={{ padding: 12 }}>
        <TextInput
          style={styles.input}
          placeholder="Topic (e.g. uranium, AI chips) — blank for top picks"
          placeholderTextColor={colors.dim}
          value={topic}
          onChangeText={setTopic}
          onSubmitEditing={() => setQuery(topic.trim())}
          returnKeyType="search"
          autoCapitalize="none"
          autoCorrect={false}
        />
      </View>
      {error ? (
        <ErrorView message={error} onRetry={() => load(query)} />
      ) : rows === null ? (
        <Loading label={query ? `Ranking "${query}"… this can take a minute` : "Loading watchlist…"} />
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(r) => r.ticker}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={() => load(query, true)} tintColor={colors.accent} />
          }
          ListEmptyComponent={<Text style={[styles.dim, { padding: 24 }]}>No candidates for this topic.</Text>}
          renderItem={({ item }) => (
            <Pressable
              onPress={() => router.push({ pathname: "/stock/[symbol]", params: { symbol: item.ticker } })}
              style={({ pressed }) => [styles.listRow, pressed ? { backgroundColor: colors.panel } : null]}
            >
              <Text style={[styles.small, { width: 24 }]}>{item.rank}</Text>
              <View style={{ flex: 1 }}>
                <Text style={styles.sym}>{item.ticker}</Text>
                <Text style={styles.small} numberOfLines={1}>
                  {item.companyName ?? ""}
                  {item.classification ? ` · ${item.classification}` : ""}
                </Text>
              </View>
              <Text style={[styles.small, { color: colors.text }]}>{fmtPrice(item.lastPrice)}</Text>
              <Text style={[styles.score, { color: colors[scoreTone(item.overallScore)] }]}>
                {fmtScore(item.overallScore)}
              </Text>
            </Pressable>
          )}
        />
      )}
    </View>
  );
}
