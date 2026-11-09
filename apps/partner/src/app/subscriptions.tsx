import Ionicons from '@expo/vector-icons/Ionicons';
import { FlatList, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { Card, colors, enter, Loading, Notice, radius } from '@mealmate/ui';

import type { Subscriptions } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { useResource } from '@/lib/use-resource';

export default function SubscriptionsScreen() {
  const subscriptions = useResource<Subscriptions>('/subscriptions');

  if (!subscriptions.data) return <Loading error={subscriptions.error} />;

  const { summary, items } = subscriptions.data;

  return (
    <FlatList
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.content}
      data={items}
      keyExtractor={(sub) => sub.id}
      refreshControl={
        <RefreshControl refreshing={subscriptions.refreshing} onRefresh={subscriptions.refresh} tintColor={colors.brand} />
      }
      ListHeaderComponent={
        <View style={styles.summary}>
          <Summary label="Active" value={summary.activeCount} />
          <Summary label="Paused" value={summary.pausedCount} />
          <Summary label="Meals to cook" value={summary.totalRemainingMeals} />
        </View>
      }
      renderItem={({ item, index }) => (
        <Card entering={enter(index)}>
          <View style={styles.row}>
            <View style={styles.avatar}>
              <Ionicons name="person" size={18} color={colors.brand} />
            </View>
            <View style={styles.body}>
              <Text style={styles.name}>{item.customer.fullName ?? 'Customer'}</Text>
              {item.customer.phone && <Text style={styles.meta}>{item.customer.phone}</Text>}
            </View>
            <Text style={styles.status}>{item.status}</Text>
          </View>
          <Text style={styles.meta}>
            {item.mealsRemaining} of {item.mealsTotal} meals left · {formatDate(item.startDate)}
            {item.endDate ? ` – ${formatDate(item.endDate)}` : ''}
          </Text>
        </Card>
      )}
      ListEmptyComponent={<Notice text="No subscriptions yet." />}
    />
  );
}

function Summary({ label, value }: { label: string; value: number }) {
  return (
    <View style={styles.summaryItem}>
      <Text style={styles.summaryValue}>{value}</Text>
      <Text style={styles.summaryLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 10 },
  summary: { flexDirection: 'row', gap: 8, marginBottom: 4 },
  summaryItem: { flex: 1, backgroundColor: colors.brandSoft, borderRadius: radius.md, padding: 12 },
  summaryValue: { fontSize: 22, fontWeight: '800', color: colors.brand },
  summaryLabel: { fontSize: 12, fontWeight: '700', color: colors.muted },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  avatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.brandSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: { flex: 1 },
  name: { fontSize: 16, fontWeight: '800', color: colors.text },
  meta: { fontSize: 13, color: colors.muted },
  status: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.brand,
    backgroundColor: colors.brandSoft,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.pill,
    overflow: 'hidden',
    textTransform: 'capitalize',
  },
});
