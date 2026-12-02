import { useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { FlatList, Pressable, Text, TextInput, View } from "react-native";

import { api, type LookupMatch } from "../../src/api";
import { colors } from "../../src/theme";
import { Badge, Loading, styles } from "../../src/ui";

export default function SearchScreen() {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [matches, setMatches] = useState<LookupMatch[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);

  // Debounced lookup; a stale response never overwrites a newer one.
  useEffect(() => {
    const term = q.trim();
    if (term.length < 1) {
      setMatches([]);
      setError(null);
      return;
    }
    const id = ++seq.current;
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await api.lookup(term);
        if (id === seq.current) {
          setMatches(res.matches ?? []);
          setError(null);
        }
      } catch (e) {
        if (id === seq.current) setError((e as Error).message);
      } finally {
        if (id === seq.current) setLoading(false);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [q]);

  const open = (symbol: string) => router.push({ pathname: "/stock/[symbol]", params: { symbol: symbol.toUpperCase() } });
  const exact = /^[A-Za-z.\-]{1,6}$/.test(q.trim());

  return (
    <View style={styles.screen}>
      <View style={{ padding: 12, gap: 8 }}>
        <TextInput
          style={styles.input}
          placeholder="Company or ticker (rivian, NVDA)"
          placeholderTextColor={colors.dim}
          value={q}
          onChangeText={setQ}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="go"
          onSubmitEditing={() => {
            const first = matches[0];
            if (first) open(first.symbol);
            else if (exact) open(q.trim());
          }}
        />
        {exact && !matches.some((m) => m.symbol.toUpperCase() === q.trim().toUpperCase()) ? (
          <Pressable onPress={() => open(q.trim())}>
            <Text style={styles.link}>Open {q.trim().toUpperCase()} directly →</Text>
          </Pressable>
        ) : null}
      </View>
      {loading && matches.length === 0 ? (
        <Loading />
      ) : error ? (
        <Text style={[styles.dim, { color: colors.neg, padding: 16 }]}>{error}</Text>
      ) : (
        <FlatList
          data={matches}
          keyboardShouldPersistTaps="handled"
          keyExtractor={(m) => `${m.symbol}:${m.exchange ?? ""}`}
          ListEmptyComponent={
            q.trim() ? undefined : <Text style={[styles.dim, { padding: 24 }]}>Find a ticker by company name.</Text>
          }
          renderItem={({ item }) => (
            <Pressable
              onPress={() => open(item.symbol)}
              style={({ pressed }) => [styles.listRow, pressed ? { backgroundColor: colors.panel } : null]}
            >
              <View style={{ flex: 1 }}>
                <Text style={styles.sym}>{item.symbol}</Text>
                <Text style={styles.small} numberOfLines={1}>
                  {item.name}
                  {item.exchange ? ` · ${item.exchange}` : ""}
                </Text>
              </View>
              {item.hasReport ? <Badge text="report" tone="accent" /> : null}
            </Pressable>
          )}
        />
      )}
    </View>
  );
}
