import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { FadeOut } from 'react-native-reanimated';
import { Button, Card, colors, enter, layout, Loading, radius, Tap, useSheet } from '@mealmate/ui';

import { DishPhotoTile } from '@/components/DishPhotoTile';
import type { Menu, MenuItem, Offers } from '@/lib/api';
import { formatInr } from '@/lib/format';
import { useSession } from '@/lib/session';
import { useResource } from '@/lib/use-resource';

export default function MenuScreen() {
  const { request } = useSession();
  const alert = useSheet();
  const menus = useResource<Menu[]>('/menu');
  const offers = useResource<Offers>('/offer');

  if (!menus.data) return <Loading error={menus.error} />;
  const withoutPhoto = menus.data.reduce((sum, menu) => sum + menu.items.filter((item) => !item.imageUrl).length, 0);

  async function run(action: Promise<unknown>) {
    try {
      await action;
    } catch (e) {
      alert('Could not update menu', (e as Error).message);
    }
    await menus.reload();
  }

  function toggle(item: MenuItem) {
    menus.setData((current) =>
      current?.map((menu) => ({
        ...menu,
        items: menu.items.map((i) => (i.id === item.id ? { ...i, isAvailable: !i.isAvailable } : i)),
      })),
    );
    void run(
      request(`/menu/items/${item.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isAvailable: !item.isAvailable }),
      }),
    );
  }

  function photoChanged(updated: MenuItem) {
    menus.setData((current) =>
      current?.map((menu) => ({
        ...menu,
        items: menu.items.map((i) => (i.id === updated.id ? { ...i, imageUrl: updated.imageUrl } : i)),
      })),
    );
  }

  function remove(item: MenuItem) {
    alert('Remove dish?', `${item.name} will be removed from your menu.`, [
      { text: 'Remove dish', style: 'destructive', onPress: () => run(request(`/menu/items/${item.id}`, { method: 'DELETE' })) },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }

  return (
    <ScrollView
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={menus.refreshing} onRefresh={menus.refresh} tintColor={colors.brand} />}
    >
      <Tap onPress={() => router.push('/scan-menu')} style={styles.scan}>
        <View style={styles.scanIcon}>
          <Ionicons name="scan" size={22} color={colors.accentBright} />
        </View>
        <View style={styles.flex}>
          <Text style={styles.scanTitle}>Scan your menu card</Text>
          <Text style={styles.scanText}>Add every dish with its price from one photo</Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={colors.onDarkMuted} />
      </Tap>

      <Tap onPress={() => router.push('/offers')} style={styles.offers}>
        <View style={styles.offersIcon}>
          <Ionicons name="pricetags" size={20} color={colors.accent} />
        </View>
        <View style={styles.flex}>
          <Text style={styles.offersTitle}>
            {offers.data?.offer ? `${offers.data.offer.badge} is live` : 'Offers & discounts'}
          </Text>
          <Text style={styles.offersText} numberOfLines={2}>
            {offers.data?.offer
              ? offers.data.offer.label
              : offers.data?.dishOffers.length
                ? `${offers.data.dishOffers.length} dish${offers.data.dishOffers.length === 1 ? '' : 'es'} on offer · add an order discount`
                : 'Give a discount to get more orders'}
          </Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={colors.muted} />
      </Tap>

      {withoutPhoto > 0 && (
        <View style={styles.photoHint}>
          <Ionicons name="camera-outline" size={18} color={colors.accent} />
          <Text style={styles.photoHintText}>
            {withoutPhoto} dish{withoutPhoto === 1 ? '' : 'es'} without a photo. Tap the photo square on a dish to add one.
          </Text>
        </View>
      )}

      {menus.data.map((menu) => (
        <View key={menu.id} style={styles.menu}>
          <View style={styles.menuHeader}>
            <Text style={styles.menuTitle}>{menu.title}</Text>
            <Text style={[styles.badge, menu.isPublished ? styles.live : styles.pending]}>
              {menu.isPublished ? '● Live' : 'Awaiting approval'}
            </Text>
          </View>

          {menu.items.length === 0 && (
            <Card entering={enter()} style={styles.empty}>
              <Ionicons name="restaurant-outline" size={34} color={colors.muted} />
              <Text style={styles.emptyText}>No dishes yet</Text>
              <Button title="Add your first dish" icon="add" onPress={() => router.push('/add-item')} />
            </Card>
          )}

          {menu.items.map((item, index) => (
            <Card
              key={item.id}
              entering={enter(index)}
              exiting={FadeOut}
              layout={layout}
              style={[styles.item, !item.isAvailable && styles.soldOut]}
            >
              <DishPhotoTile item={item} onChanged={photoChanged} />
              <View style={styles.itemBody}>
                <View style={styles.nameRow}>
                  <View style={[styles.vegMark, { borderColor: item.isVeg ? colors.brand : colors.danger }]}>
                    <View style={[styles.vegDot, { backgroundColor: item.isVeg ? colors.brand : colors.danger }]} />
                  </View>
                  <Text style={styles.itemName}>{item.name}</Text>
                </View>
                <View style={styles.metaRow}>
                  {item.offerPricePaise && item.offerPricePaise < item.pricePaise ? (
                    <>
                      <Text style={styles.price}>{formatInr(item.offerPricePaise)}</Text>
                      <Text style={styles.priceOld}>{formatInr(item.pricePaise)}</Text>
                      <Text style={styles.offerTag}>OFFER</Text>
                    </>
                  ) : (
                    <Text style={styles.price}>{formatInr(item.pricePaise)}</Text>
                  )}
                  {item.dailyCapacity ? <Text style={styles.meta}>{item.dailyCapacity}/day</Text> : null}
                  {!item.isAvailable && <Text style={styles.soldOutText}>Sold out</Text>}
                </View>
                {item.description && (
                  <Text style={styles.description} numberOfLines={2}>
                    {item.description}
                  </Text>
                )}
              </View>
              <View style={styles.actions}>
                <Switch
                  value={item.isAvailable}
                  onValueChange={() => toggle(item)}
                  trackColor={{ true: colors.brand }}
                />
                <Pressable hitSlop={10} onPress={() => remove(item)}>
                  <Ionicons name="trash-outline" size={20} color={colors.muted} />
                </Pressable>
              </View>
            </Card>
          ))}
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  scan: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.brandDark, borderRadius: radius.lg, padding: 14 },
  scanIcon: { width: 42, height: 42, borderRadius: 21, backgroundColor: 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center' },
  scanTitle: { color: colors.onDark, fontSize: 15, fontWeight: '800' },
  scanText: { color: colors.onDarkMuted, fontSize: 12, marginTop: 2 },
  offers: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.accentSoft,
    borderRadius: radius.lg,
    padding: 14,
    borderWidth: 1,
    borderColor: 'rgba(232, 133, 12, 0.25)',
  },
  offersIcon: { width: 42, height: 42, borderRadius: 21, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center' },
  offersTitle: { color: colors.text, fontSize: 15, fontWeight: '800' },
  offersText: { color: colors.muted, fontSize: 12, marginTop: 2 },
  priceOld: { fontSize: 12, color: colors.muted, textDecorationLine: 'line-through' },
  offerTag: {
    fontSize: 9.5,
    fontWeight: '900',
    color: colors.onDark,
    backgroundColor: colors.accent,
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
    overflow: 'hidden',
    letterSpacing: 0.4,
  },
  photoHint: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.accentSoft, borderRadius: radius.md, padding: 12 },
  photoHintText: { flex: 1, fontSize: 12.5, color: colors.text, lineHeight: 18 },
  content: { padding: 16, gap: 16 },
  menu: { gap: 12 },
  menuHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  menuTitle: { fontSize: 20, fontWeight: '800', color: colors.text, flexShrink: 1 },
  badge: {
    fontSize: 12,
    fontWeight: '800',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
    overflow: 'hidden',
  },
  live: { backgroundColor: colors.brandSoft, color: colors.brand },
  pending: { backgroundColor: colors.accentSoft, color: colors.accent },
  empty: { alignItems: 'center', paddingVertical: 24 },
  emptyText: { fontSize: 16, fontWeight: '700', color: colors.muted, marginBottom: 6 },
  item: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  soldOut: { opacity: 0.6 },
  nameRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  vegMark: {
    width: 16,
    height: 16,
    borderWidth: 1.5,
    borderRadius: 4,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 3,
  },
  vegDot: { width: 7, height: 7, borderRadius: 4 },
  itemBody: { flex: 1, gap: 6 },
  itemName: { fontSize: 17, fontWeight: '800', color: colors.text, flexShrink: 1 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  price: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.accent,
    backgroundColor: colors.accentSoft,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.pill,
    overflow: 'hidden',
  },
  meta: { fontSize: 13, fontWeight: '600', color: colors.muted },
  soldOutText: { fontSize: 12, fontWeight: '800', color: colors.danger },
  description: { fontSize: 13, color: colors.muted, lineHeight: 18 },
  actions: { alignItems: 'center', gap: 14 },
});
