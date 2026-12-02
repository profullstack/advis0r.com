import { Stack, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Pressable, RefreshControl, ScrollView, Text, View } from "react-native";

import { api, type CryptoReport } from "../../src/api";
import { ago, fmtBig, fmtNum, fmtPct, fmtPrice, fmtScore, fmtTime, scoreTone } from "../../src/format";
import { colors } from "../../src/theme";
import { Badge, Card, Disclaimer, ErrorView, Loading, SectionTitle, Stat, styles } from "../../src/ui";
import { useWatchlist } from "../../src/watchlist";

export default function CryptoScreen() {
  const params = useLocalSearchParams<{ slug: string }>();
  const slug = String(params.slug ?? "").toUpperCase();
  const pair = slug.replace("-", "/");
  const watch = useWatchlist();
  const [data, setData] = useState<CryptoReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      setError(null);
      try {
        setData(await api.cryptoReport(slug));
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setRefreshing(false);
      }
    },
    [slug],
  );

  useEffect(() => {
    load();
  }, [load]);

  const symbol = data?.symbol ?? pair;
  const saved = watch.has("crypto", symbol);
  const header = (
    <Stack.Screen
      options={{
        title: symbol,
        headerRight: () => (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={saved ? "Remove from watchlist" : "Add to watchlist"}
            hitSlop={12}
            onPress={() => watch.toggle({ kind: "crypto", symbol, name: data?.name })}
          >
            <Text style={{ color: saved ? colors.warn : colors.dim, fontSize: 22 }}>{saved ? "★" : "☆"}</Text>
          </Pressable>
        ),
      }}
    />
  );

  if (error)
    return (
      <>
        {header}
        <ErrorView message={error} onRetry={() => load()} />
      </>
    );
  if (!data)
    return (
      <>
        {header}
        <Loading label={`Loading ${pair}…`} />
      </>
    );

  const snap = data.snapshot;
  const price = snap?.latestTrade?.price;
  const ts = snap?.latestTrade?.timestamp;
  const chg = snap?.change?.percent;
  const f = data.fundamentals;
  const t = data.technical;

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} tintColor={colors.accent} />}
    >
      {header}
      <View style={{ gap: 4 }}>
        <Text style={styles.h1}>{data.symbol}</Text>
        <Text style={styles.small}>{data.name}</Text>
      </View>

      <Disclaimer />

      <Card>
        <View style={styles.row}>
          <Text style={[styles.h1, { fontSize: 30 }]}>{fmtPrice(price)}</Text>
          {snap?.delayed ? <Badge text="delayed" tone="warn" /> : <Badge text="live" tone="pos" />}
        </View>
        {chg != null ? (
          <Text style={{ color: chg >= 0 ? colors.pos : colors.neg, fontWeight: "700" }}>{fmtPct(chg)} today</Text>
        ) : null}
        <Text style={styles.small}>last trade {fmtTime(ts)}</Text>
        {snap?.latestQuote ? (
          <Text style={styles.small}>
            bid {fmtPrice(snap.latestQuote.bidPrice)} · ask {fmtPrice(snap.latestQuote.askPrice)}
          </Text>
        ) : null}
      </Card>

      <Card>
        <View style={[styles.row, { flexWrap: "wrap" }]}>
          <Stat
            label="Technical"
            value={`${fmtScore(data.technicalScore?.score)}/100`}
            tone={scoreTone(data.technicalScore?.score)}
          />
          <Stat label="RSI 14" value={t?.rsi14 != null ? t.rsi14.toFixed(1) : "—"} />
          <Stat label="Trend" value={t?.trend ?? "—"} />
        </View>
        {data.technicalScore?.breakdown ? (
          <Text style={styles.small}>
            {Object.entries(data.technicalScore.breakdown)
              .map(([k, v]) => `${k} ${fmtNum(v, 1)}`)
              .join(" · ")}
          </Text>
        ) : null}
      </Card>

      {f ? (
        <Card>
          <SectionTitle>Market</SectionTitle>
          <View style={[styles.row, { flexWrap: "wrap" }]}>
            <Stat label="Market cap" value={fmtBig(f.marketCap)} />
            <Stat label="Rank" value={f.marketCapRank != null ? `#${f.marketCapRank}` : "—"} />
            <Stat label="24h volume" value={fmtBig(f.volume24h)} />
          </View>
          <View style={[styles.row, { flexWrap: "wrap" }]}>
            <Stat label="All-time high" value={fmtPrice(f.ath)} />
            <Stat label="From ATH" value={fmtPct(f.athChangePercent)} tone={(f.athChangePercent ?? 0) >= 0 ? "pos" : "neg"} />
            <Stat
              label="Supply"
              value={
                f.circulatingSupply != null
                  ? `${fmtNum(f.circulatingSupply, 0)}${f.maxSupply ? ` / ${fmtNum(f.maxSupply, 0)}` : ""}`
                  : "—"
              }
            />
          </View>
        </Card>
      ) : null}

      {data.caveats?.length ? (
        <Card>
          <SectionTitle>Caveats</SectionTitle>
          {data.caveats.map((c, i) => (
            <Text key={i} style={styles.body}>
              • {c}
            </Text>
          ))}
        </Card>
      ) : null}

      <Text style={styles.small}>Generated {ago(data.generatedAt)}</Text>
      <Disclaimer detail={data.disclaimer} />
    </ScrollView>
  );
}
