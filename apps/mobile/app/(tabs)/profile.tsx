import React, { useEffect, useState } from 'react';
import { Linking, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import Constants from 'expo-constants';
import { useRouter, type Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import Animated from 'react-native-reanimated';
import {
  ActionList,
  colors,
  enter,
  Loading,
  PRIVACY_URL,
  radius,
  shadow,
  Tap,
  useSheet,
  usePushPermission,
  useVoiceAlerts,
  type IconName,
} from '@mealmate/ui';
import { AddAddressModal } from '@/components/AddAddressModal';
import { addressPoint, CustomerAddress, CustomerService, Me, signOut } from '@/lib/api';
import { FROM_ACCOUNT } from '@/lib/back-to-account';
import { usePinAreas } from '@/lib/pin-areas';

/** "9876543210" → "+91 98765 43210"; other formats are shown as saved. */
function formatPhone(phone: string | null) {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, '').slice(-10);
  return digits.length === 10 ? `+91 ${digits.slice(0, 5)} ${digits.slice(5)}` : phone;
}

/** Up to two initials, e.g. "Asha Verma" → "AV". */
function initials(name: string | null | undefined) {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean);
  return (parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1][0] : '') || '?';
}

export default function ProfileScreen() {
  const router = useRouter();
  const alert = useSheet();
  const notifications = usePushPermission();
  const voice = useVoiceAlerts();
  const [me, setMe] = useState<Me>();
  const [addresses, setAddresses] = useState<CustomerAddress[]>([]);
  const [stats, setStats] = useState<{ orders: number; plans: number }>();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [showAddAddress, setShowAddAddress] = useState(false);
  const pinAreas = usePinAreas(addresses);

  async function loadProfile() {
    try {
      const [profile, list] = await Promise.all([CustomerService.getMe(), CustomerService.getAddresses()]);
      setMe(profile);
      setAddresses(list);
      // Counts for the header; the screen doesn't wait for them.
      void Promise.all([
        CustomerService.getOrders().catch(() => []),
        CustomerService.getPlans()
          .then((overview) => overview.plans)
          .catch(() => []),
      ]).then(([orders, plans]) =>
        setStats({
          orders: orders.filter((o) => o.status === 'delivered').length,
          plans: plans.filter((p) => p.status === 'active').length,
        }),
      );
    } catch {
      // ignore
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  useEffect(() => {
    loadProfile();
  }, []);

  function confirmDeleteAccount() {
    alert(
      'Delete your account?',
      'Your profile and saved addresses will be removed and you will be signed out. Past orders stay in MealMate records. This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete account',
          style: 'destructive',
          onPress: async () => {
            try {
              await CustomerService.deleteAccount();
              signOut();
            } catch (err) {
              alert('Could not delete account', err instanceof Error ? err.message : 'Please try again');
            }
          },
        },
      ],
    );
  }

  function confirmRemoveAddress(address: CustomerAddress) {
    alert('Remove this address?', `${address.pgName || 'This address'} will be removed from your saved places.`, [
      { text: 'Keep it', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          try {
            await CustomerService.deleteAddress(address.id);
            setAddresses((list) => list.filter((a) => a.id !== address.id));
          } catch (err) {
            alert('Could not remove it', err instanceof Error ? err.message : 'Please try again.');
          }
        },
      },
    ]);
  }

  // Show the account only once it has loaded, so empty placeholders don't flash and then jump.
  if (loading) return <Loading />;

  const notificationsOn = notifications.permission === 'granted';
  const quickActions: { icon: IconName; label: string; tint: string; bg: string; onPress: () => void }[] = [
    { icon: 'receipt-outline', label: 'My orders', tint: colors.brand, bg: colors.brandSoft, onPress: () => router.navigate({ pathname: '/(tabs)/orders', params: FROM_ACCOUNT } as Href) },
    { icon: 'calendar-outline', label: 'Meal plans', tint: colors.accent, bg: colors.accentSoft, onPress: () => router.navigate({ pathname: '/(tabs)/subscriptions', params: FROM_ACCOUNT } as Href) },
    { icon: 'chatbubbles-outline', label: 'Support', tint: '#2563eb', bg: '#e6efff', onPress: () => router.push('/support') },
    {
      icon: notificationsOn ? 'notifications' : 'notifications-off-outline',
      label: notificationsOn ? 'Alerts on' : 'Turn on alerts',
      tint: notificationsOn ? '#7c3aed' : colors.danger,
      bg: notificationsOn ? '#f1eaff' : colors.dangerSoft,
      onPress: () => (notificationsOn ? Linking.openSettings() : notifications.enable()),
    },
  ];
  const phone = formatPhone(me?.phone ?? null);

  return (
    <View style={styles.safe}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); loadProfile(); }} />
        }>
        {/* Profile hero */}
        <Animated.View entering={enter(0)} style={styles.hero}>
          <View style={styles.heroGlow} />
          <View style={styles.heroTop}>
            <View style={styles.avatarRing}>
              <View style={styles.avatar}>
                <Text style={styles.avatarText}>{initials(me?.fullName).toUpperCase()}</Text>
              </View>
            </View>
            <View style={styles.heroText}>
              <Text style={styles.name} numberOfLines={1}>{me?.fullName || 'MealMate member'}</Text>
              {me?.email && (
                <View style={styles.contactRow}>
                  <Ionicons name="mail-outline" size={13} color={colors.onDarkMuted} />
                  <Text style={styles.contact} numberOfLines={1}>{me.email}</Text>
                </View>
              )}
              {phone && (
                <View style={styles.contactRow}>
                  <Ionicons name="call-outline" size={13} color={colors.onDarkMuted} />
                  <Text style={styles.contact}>{phone}</Text>
                </View>
              )}
            </View>
          </View>
          <View style={styles.statsRow}>
            <Stat value={stats?.orders} label="Meals enjoyed" />
            <View style={styles.statDivider} />
            <Stat value={stats?.plans} label="Active plans" />
            <View style={styles.statDivider} />
            <Stat value={addresses.length} label="Saved PGs" />
          </View>
        </Animated.View>

        {/* Quick actions */}
        <Animated.View entering={enter(1)} style={styles.quickGrid}>
          {quickActions.map((action) => (
            <Tap key={action.label} style={styles.quickTile} onPress={action.onPress} accessibilityRole="button">
              <View style={[styles.quickIcon, { backgroundColor: action.bg }]}>
                <Ionicons name={action.icon} size={20} color={action.tint} />
              </View>
              <Text style={styles.quickLabel} numberOfLines={1}>{action.label}</Text>
            </Tap>
          ))}
        </Animated.View>

        {/* Saved addresses */}
        <Animated.View entering={enter(2)}>
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionTitle}>Saved PG & hostel addresses</Text>
            <Text style={styles.sectionCount}>{addresses.length}</Text>
          </View>

          {addresses.map((addr) => {
            const area = pinAreas[addr.id];
            const pinned = addressPoint(addr) !== null;
            return (
              <View key={addr.id} style={[styles.addressCard, addr.isDefault && styles.addressCardDefault]}>
                <View style={[styles.addrIcon, addr.isDefault && styles.addrIconDefault]}>
                  <Ionicons name={addr.isDefault ? 'home' : 'home-outline'} size={18} color={addr.isDefault ? colors.onDark : colors.brand} />
                </View>
                <View style={styles.addrBody}>
                  <View style={styles.addrTitleRow}>
                    <Text style={styles.addrTitle} numberOfLines={1}>
                      {addr.pgName || addr.label || 'PG'}
                    </Text>
                    {addr.isDefault && (
                      <View style={styles.defaultChip}>
                        <Text style={styles.defaultChipText}>DEFAULT</Text>
                      </View>
                    )}
                  </View>
                  {addr.roomFlat ? <Text style={styles.addrRoom}>Room {addr.roomFlat}</Text> : null}
                  <Text style={styles.addrLine} numberOfLines={2}>
                    {addr.line1}
                    {addr.landmark ? ` · Near ${addr.landmark}` : ''}
                  </Text>
                  <View style={styles.pinRow}>
                    <Ionicons
                      name={pinned ? 'location' : 'alert-circle'}
                      size={12}
                      color={pinned ? colors.brand : colors.danger}
                    />
                    <Text style={[styles.pinText, !pinned && { color: colors.danger }]} numberOfLines={1}>
                      {pinned ? `Map pin: ${area ?? 'pinned'}` : 'No map pin — add this address again to order'}
                    </Text>
                  </View>
                </View>
                <Pressable
                  hitSlop={10}
                  style={styles.addrDelete}
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ${addr.pgName || 'address'}`}
                  onPress={() => confirmRemoveAddress(addr)}>
                  <Ionicons name="trash-outline" size={18} color={colors.muted} />
                </Pressable>
              </View>
            );
          })}

          <Tap style={styles.addAddress} onPress={() => setShowAddAddress(true)} accessibilityRole="button">
            <View style={styles.addAddressIcon}>
              <Ionicons name="add" size={20} color={colors.brand} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.addAddressTitle}>{addresses.length ? 'Add another PG / hostel' : 'Add your PG / hostel'}</Text>
              <Text style={styles.addAddressSub}>We show kitchens within 1 km of it</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.muted} />
          </Tap>
        </Animated.View>

        {/* Help & policies */}
        <Animated.View entering={enter(3)}>
          <Text style={styles.groupLabel}>Help & policies</Text>
          <ActionList
            actions={[
              {
                icon: 'help-buoy-outline',
                title: 'Help & support',
                subtitle: 'Raise a ticket or call us',
                onPress: () => router.push('/support'),
              },
              {
                icon: 'shield-checkmark-outline',
                title: 'Food safety & FSSAI',
                subtitle: 'How our kitchens are checked',
                onPress: () => router.push('/food-safety'),
              },
              {
                icon: 'document-text-outline',
                title: 'Cancellation & skip policy',
                onPress: () => router.push('/cancellation-policy'),
              },
              {
                icon: 'lock-closed-outline',
                title: 'Privacy policy',
                onPress: () => Linking.openURL(PRIVACY_URL),
              },
            ]}
          />
        </Animated.View>

        {/* Account */}
        <Animated.View entering={enter(4)}>
          <Text style={styles.groupLabel}>Account</Text>
          <ActionList
            actions={[
              ...(notifications.permission === 'unsupported'
                ? []
                : [
                    {
                      icon: 'notifications-outline' as const,
                      title: 'Notifications',
                      subtitle: notificationsOn
                        ? 'On · order updates, refunds and support replies'
                        : notifications.permission === 'denied'
                          ? 'Off · tap to turn on in Settings'
                          : 'Off · tap to get order updates',
                      onPress: () => (notificationsOn ? Linking.openSettings() : notifications.enable()),
                    },
                  ]),
              ...(voice.supported
                ? [
                    {
                      icon: 'volume-high-outline' as const,
                      title: 'Voice alerts',
                      subtitle: voice.enabled
                        ? 'On · "Aapka khana raste mein hai" bolkar batayega'
                        : 'Off · order updates bolkar sunne ke liye on karein',
                      toggle: { value: voice.enabled, onChange: (on: boolean) => void voice.setEnabled(on) },
                    },
                  ]
                : []),
              {
                icon: 'log-out-outline',
                title: 'Sign out',
                subtitle: 'You can sign back in anytime',
                onPress: () =>
                  alert('Sign out?', undefined, [
                    { text: 'Cancel', style: 'cancel' },
                    { text: 'Sign out', style: 'destructive', onPress: signOut },
                  ]),
              },
              {
                icon: 'trash-outline',
                title: 'Delete account',
                subtitle: 'Remove your profile and saved addresses',
                danger: true,
                onPress: confirmDeleteAccount,
              },
            ]}
          />
        </Animated.View>

        <View style={styles.footer}>
          <Text style={styles.footerBrand}>
            Meal<Text style={{ color: colors.accent }}>Mate</Text>
          </Text>
          <Text style={styles.footerText}>Version {Constants.expoConfig?.version ?? '1.0.0'} · Ghar ka khana, roz</Text>
        </View>
      </ScrollView>

      <AddAddressModal
        visible={showAddAddress}
        onClose={() => setShowAddAddress(false)}
        onSaved={() => {
          setShowAddAddress(false);
          loadProfile();
        }}
      />
    </View>
  );
}

function Stat({ value, label }: { value?: number; label: string }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statValue}>{value ?? '–'}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  scroll: { flex: 1, backgroundColor: colors.bg },
  scrollContent: { padding: 16, paddingBottom: 32, gap: 18 },

  hero: {
    backgroundColor: colors.brandDark,
    borderRadius: radius.lg + 4,
    padding: 18,
    overflow: 'hidden',
    ...shadow,
  },
  // A soft saffron light in the corner, so the card isn't a flat block of green.
  heroGlow: {
    position: 'absolute',
    top: -70,
    right: -50,
    width: 190,
    height: 190,
    borderRadius: 95,
    backgroundColor: colors.accentBright,
    opacity: 0.16,
  },
  heroTop: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  avatarRing: {
    padding: 3,
    borderRadius: 36,
    borderWidth: 2,
    borderColor: 'rgba(245, 158, 11, 0.55)',
  },
  avatar: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: colors.accentBright,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { fontSize: 22, fontWeight: '900', color: colors.brandDark, letterSpacing: 0.5 },
  heroText: { flex: 1, gap: 3 },
  name: { fontSize: 21, fontWeight: '900', color: colors.onDark, marginBottom: 2 },
  contactRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  contact: { flex: 1, fontSize: 13, color: colors.onDarkMuted },
  statsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 18,
    paddingVertical: 12,
    borderRadius: radius.md,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  stat: { flex: 1, alignItems: 'center', gap: 2 },
  statValue: { fontSize: 20, fontWeight: '900', color: colors.onDark },
  statLabel: { fontSize: 11.5, fontWeight: '600', color: colors.onDarkMuted },
  statDivider: { width: 1, alignSelf: 'stretch', marginVertical: 4, backgroundColor: 'rgba(255,255,255,0.14)' },

  quickGrid: { flexDirection: 'row', gap: 10 },
  quickTile: {
    flex: 1,
    alignItems: 'center',
    gap: 8,
    paddingVertical: 14,
    paddingHorizontal: 4,
    borderRadius: radius.md + 2,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line,
  },
  quickIcon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  quickLabel: { fontSize: 12, fontWeight: '700', color: colors.text },

  sectionHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 },
  sectionTitle: { fontSize: 16, fontWeight: '800', color: colors.text },
  sectionCount: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.brand,
    backgroundColor: colors.brandSoft,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    overflow: 'hidden',
  },
  addressCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: colors.line,
  },
  addressCardDefault: { borderColor: colors.brand, borderWidth: 1.5 },
  addrIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: colors.brandSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addrIconDefault: { backgroundColor: colors.brand },
  addrBody: { flex: 1, gap: 2 },
  addrTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  addrTitle: { flexShrink: 1, fontSize: 15, fontWeight: '800', color: colors.text },
  defaultChip: { backgroundColor: colors.accentSoft, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 },
  defaultChipText: { fontSize: 9.5, fontWeight: '900', color: colors.accent, letterSpacing: 0.5 },
  addrRoom: { fontSize: 13, fontWeight: '700', color: colors.brandDark },
  addrLine: { fontSize: 12.5, lineHeight: 17, color: colors.muted, marginTop: 1 },
  pinRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 6 },
  pinText: { flex: 1, fontSize: 11.5, fontWeight: '600', color: colors.brand },
  addrDelete: { padding: 2 },
  addAddress: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: radius.lg,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: colors.brand,
    backgroundColor: colors.card,
  },
  addAddressIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: colors.brandSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addAddressTitle: { fontSize: 14.5, fontWeight: '800', color: colors.brandDark },
  addAddressSub: { fontSize: 12, color: colors.muted, marginTop: 1 },

  groupLabel: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.muted,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    marginBottom: 8,
    marginLeft: 4,
  },
  footer: { alignItems: 'center', gap: 2, marginTop: 4 },
  footerBrand: { fontSize: 16, fontWeight: '900', color: colors.brandDark },
  footerText: { fontSize: 12, color: colors.muted },
});
