import { FlatList, RefreshControl, StyleSheet, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { Card, colors, enter, Loading, Notice, radius, shadow } from '@mealmate/ui';

import { STATUS_LABEL } from '@/components/OrderCard';
import type { Payouts } from '@/lib/api';
import { formatDate, formatInr } from '@/lib/format';
import { useResource } from '@/lib/use-resource';

export default function PayoutsScreen() {
  const payouts = useResource<Payouts>('/payouts');

  if (!payouts.data) return <Loading error={payouts.error} />;

  const { summary, ledger } = payouts.data;

  return (
    <FlatList
      contentContainerStyle={styles.content}
      data={ledger}
      keyExtractor={(row) => row.orderId}
      refreshControl={<RefreshControl refreshing={payouts.refreshing} onRefresh={payouts.refresh} tintColor={colors.brand} />}
      ListHeaderComponent={
        <View style={styles.header}>
          <Animated.View entering={enter(0)} style={styles.hero}>
            <Text style={styles.eyebrow}>Net payable</Text>
            <Text style={styles.heroValue}>{formatInr(summary.netPayablePaise)}</Text>
            <Text style={styles.heroMeta}>Next settlement · {formatDate(summary.nextSettlementDate)}</Text>
            <View style={styles.breakdown}>
              <Figure label="Food sales" value={formatInr(summary.grossSalesPaise)} />
              <Figure label="Delivery fees" value={`+ ${formatInr(summary.totalDeliveryFeesPaise)}`} />
              <Figure label="Platform fees" value={`− ${formatInr(summary.totalPlatformFeesPaise)}`} />
            </View>
            {(summary.totalOfferDiscountPaise ?? 0) > 0 && (
              <Text style={styles.heroMeta}>Food sales are after {formatInr(summary.totalOfferDiscountPaise!)} of your offer discounts</Text>
            )}
          </Animated.View>
          <Text style={styles.section}>Earnings ledger</Text>
        </View>
      }
      renderItem={({ item, index }) => (
        <Card entering={enter(index + 1)} style={styles.entry}>
          <View>
            <Text style={styles.entryId}>#{item.orderId.slice(-6).toUpperCase()}</Text>
            <Text style={styles.entryMeta}>
              {formatDate(item.date)} · {item.itemCount} meal{item.itemCount === 1 ? '' : 's'} · {STATUS_LABEL[item.status]}
            </Text>
          </View>
          <Text style={styles.entryAmount}>{formatInr(item.netEarningsPaise)}</Text>
        </Card>
      )}
      ListEmptyComponent={<Notice text="Earnings appear here once orders are ready for pickup." />}
    />
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.figure}>
      <Text style={styles.figureValue}>{value}</Text>
      <Text style={styles.figureLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 10 },
  header: { gap: 14, marginBottom: 2 },
  hero: { backgroundColor: colors.brandDark, borderRadius: radius.lg + 4, padding: 20, ...shadow },
  eyebrow: { fontSize: 12, fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase', color: colors.accentBright },
  heroValue: { color: colors.onDark, fontSize: 38, fontWeight: '800', marginTop: 6 },
  heroMeta: { color: colors.onDarkMuted, fontSize: 13, marginTop: 4 },
  breakdown: {
    flexDirection: 'row',
    marginTop: 16,
    paddingTop: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(255,255,255,0.18)',
  },
  figure: { flex: 1 },
  figureValue: { fontSize: 15, fontWeight: '800', color: colors.onDark },
  figureLabel: { fontSize: 12, color: colors.onDarkMuted, marginTop: 2 },
  section: { fontSize: 18, fontWeight: '800', color: colors.text },
  entry: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 14 },
  entryId: { fontSize: 15, fontWeight: '800', color: colors.text },
  entryMeta: { fontSize: 12, color: colors.muted, marginTop: 3 },
  entryAmount: { fontSize: 17, fontWeight: '800', color: colors.brand },
});
