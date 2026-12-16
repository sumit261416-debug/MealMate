import { useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { Chip, colors, layout, Loading, Notice, usePushReceived } from '@mealmate/ui';

import { OrderCard, STATUS_LABEL } from '@/components/OrderCard';
import type { OrderPage, OrderStatus } from '@/lib/api';
import { LIVE_POLL_MS, useResource } from '@/lib/use-resource';

const FILTERS: (OrderStatus | undefined)[] = [
  undefined,
  'placed',
  'accepted',
  'preparing',
  'ready',
  'out_for_delivery',
  'delivered',
  'cancelled',
];

export default function OrdersScreen() {
  const [status, setStatus] = useState<OrderStatus>();
  const orders = useResource<OrderPage>(`/orders?pageSize=50${status ? `&status=${status}` : ''}`, LIVE_POLL_MS);
  // A new or cancelled order shows up straight away instead of at the next refresh.
  usePushReceived((data) => {
    if (data.type === 'order') void orders.reload();
  });

  return (
    <View style={styles.screen}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.filters}
        contentContainerStyle={styles.filtersContent}
      >
        {FILTERS.map((filter) => (
          <Chip
            key={filter ?? 'all'}
            label={filter ? STATUS_LABEL[filter] : 'All'}
            active={status === filter}
            onPress={() => setStatus(filter)}
          />
        ))}
      </ScrollView>

      {orders.data ? (
        <Animated.FlatList
          contentContainerStyle={styles.content}
          data={orders.data.items}
          keyExtractor={(order) => order.id}
          itemLayoutAnimation={layout}
          renderItem={({ item, index }) => <OrderCard order={item} index={index} onChanged={orders.reload} />}
          refreshControl={
            <RefreshControl refreshing={orders.refreshing} onRefresh={orders.refresh} tintColor={colors.brand} />
          }
          ListEmptyComponent={<Notice text="No orders here yet." />}
          ListFooterComponent={
            orders.data.total > orders.data.items.length ? (
              <Notice text={`Showing the latest ${orders.data.items.length} of ${orders.data.total} orders.`} />
            ) : undefined
          }
        />
      ) : (
        <Loading error={orders.error} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  filters: { flexGrow: 0, flexShrink: 0, borderBottomWidth: 1, borderBottomColor: colors.line, backgroundColor: colors.card },
  filtersContent: { gap: 8, padding: 12 },
  content: { padding: 16, gap: 12 },
});
