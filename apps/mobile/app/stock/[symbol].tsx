import { Stack, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Pressable, RefreshControl, ScrollView, Text, View, useWindowDimensions } from "react-native";

import { api, fullReportUrl, type TickerReport } from "../../src/api";
import { ago, fmtPrice, fmtScore, fmtTime, scoreTone } from "../../src/format";
import { colors } from "../../src/theme";
import {
  Badge,
  Card,
  Chip,
  Disclaimer,
  ErrorView,
  ExternalLink,
  Loading,
  SectionTitle,
  Sparkline,
  Stat,
  styles,
} from "../../src/ui";
import { useWatchlist } from "../../src/watchlist";

export default function StockScreen() {
  const params = useLocalSearchParams<{ symbol: string }>();
  const symbol = String(params.symbol ?? "").toUpperCase();
  const { width } = useWindowDimensions();
  const watch = useWatchlist();
  const [data, setData] = useState<TickerReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      setError(null);
      try {
        setData(await api.ticker(symbol));
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setRefreshing(false);
      }
    },
    [symbol],
  );

  useEffect(() => {
    load();
  }, [load]);

  const saved = watch.has("stock", symbol);
  const header = (
    <Stack.Screen
      options={{
        title: symbol,
        headerRight: () => (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={saved ? "Remove from watchlist" : "Add to watchlist"}
            hitSlop={12}
            onPress={() => watch.toggle({ kind: "stock", symbol, name: data?.companyName })}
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
        <Loading label={`Loading ${symbol}… a ticker with no stored report is built now, which can take a minute`} />
      </>
    );

  const ai = data.aiAnalysis ?? null;
  const an = ai ? ai.analysis : data.analysis;
  const overall = ai?.overallScore ?? data.overallScore;
  const confidence = ai?.confidence ?? data.confidence;
  const closes = (data.bars ?? []).map((b) => b.c);
  const first = closes[0];
  const last = closes[closes.length - 1];
  const change = first && last ? ((last - first) / first) * 100 : null;
  const sources = [...(data.sources ?? [])]
    .filter((s) => s.url)
    .sort((a, b) => Date.parse(b.publishedAt ?? "") - Date.parse(a.publishedAt ?? "") || 0)
    .slice(0, 8);

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} tintColor={colors.accent} />}
    >
      {header}
      <View style={{ gap: 4 }}>
        <Text style={styles.h1}>{data.ticker}</Text>
        <Text style={styles.small}>
          {data.companyName ?? ""}
          {data.exchange ? ` · ${data.exchange}` : ""}
        </Text>
      </View>

      <Disclaimer />

      <Card>
        <View style={styles.row}>
          <Text style={[styles.h1, { fontSize: 30 }]}>{fmtPrice(data.lastPrice)}</Text>
          {data.delayed ? <Badge text="delayed" tone="warn" /> : <Badge text="live" tone="pos" />}
        </View>
        <Text style={styles.small}>
          as of {fmtTime(data.priceTimestamp)}
          {data.marketSource ? ` · ${data.marketSource}` : ""}
        </Text>
        {closes.length > 1 ? (
          <View style={{ marginTop: 8 }}>
            <Sparkline values={closes} width={width - 32 - 34} />
            <Text style={styles.small}>
              {closes.length} daily closes
              {change != null ? ` · ${change >= 0 ? "+" : ""}${change.toFixed(1)}% over the period` : ""}
            </Text>
          </View>
        ) : null}
      </Card>

      <Card>
        <View style={[styles.row, { flexWrap: "wrap" }]}>
          <Stat label="Overall" value={`${fmtScore(overall)}/100`} tone={scoreTone(overall)} />
          <Stat label="Confidence" value={`${fmtScore(confidence)}/100`} />
          <Stat
            label="Technical"
            value={`${fmtScore(data.technicalScore?.score)}/100`}
            tone={scoreTone(data.technicalScore?.score)}
          />
        </View>
        {data.classification ? <Text style={styles.small}>Classification: {data.classification}</Text> : null}
        {data.technical?.trend ? (
          <Text style={styles.small}>
            Trend {data.technical.trend}
            {data.technical.rsi14 != null ? ` · RSI ${data.technical.rsi14.toFixed(1)}` : ""}
            {data.technical.volatilityRegime ? ` · volatility ${data.technical.volatilityRegime}` : ""}
          </Text>
        ) : null}
      </Card>

      {an?.thesis ? (
        <Card>
          <SectionTitle
            right={
              ai ? <Badge text={`AI · ${ai.provider}:${ai.model}`} tone="accent2" /> : <Badge text="offline · deterministic" tone="dim" />
            }
          >
            Thesis
          </SectionTitle>
          <Text style={styles.body}>{an.thesis}</Text>
          {an.catalystSummary?.length ? (
            <>
              <Text style={[styles.small, { marginTop: 6 }]}>Catalysts</Text>
              <View style={styles.wrap}>
                {an.catalystSummary.slice(0, 6).map((c, i) => (
                  <Chip key={`c${i}`} text={`▲ ${c}`} tone="pos" />
                ))}
              </View>
            </>
          ) : null}
          {an.riskSummary?.length ? (
            <>
              <Text style={[styles.small, { marginTop: 6 }]}>Risks</Text>
              <View style={styles.wrap}>
                {an.riskSummary.slice(0, 6).map((r, i) => (
                  <Chip key={`r${i}`} text={`▼ ${r}`} tone="neg" />
                ))}
              </View>
            </>
          ) : null}
        </Card>
      ) : null}

      {sources.length ? (
        <Card>
          <SectionTitle>Newest sources</SectionTitle>
          {sources.map((s, i) => (
            <View key={`${s.url}${i}`} style={{ gap: 2, paddingVertical: 4 }}>
              <ExternalLink url={s.url}>{s.title || s.url}</ExternalLink>
              <Text style={styles.small}>
                {s.publisher ?? s.kind ?? ""}
                {s.publishedAt ? ` · ${s.publishedAt.slice(0, 10)}` : ""}
              </Text>
            </View>
          ))}
        </Card>
      ) : null}

      <Card>
        <Text style={styles.small}>
          Report generated {ago(data.reportGeneratedAt)}
          {data.reportGeneratedAt ? ` (${fmtTime(data.reportGeneratedAt)})` : ""}
        </Text>
        <ExternalLink url={fullReportUrl(data.ticker)}>Full report on advis0r →</ExternalLink>
      </Card>

      <Disclaimer detail={data.disclaimer} />
    </ScrollView>
  );
}
