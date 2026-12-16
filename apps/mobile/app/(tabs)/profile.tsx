import React, { useEffect, useState } from 'react';
import { Linking, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import Animated from 'react-native-reanimated';
import { ActionList, colors, enter, Loading, PRIVACY_URL, radius, shadow, Tap, useSheet, usePushPermission } from '@mealmate/ui';
import { AddAddressModal } from '@/components/AddAddressModal';
import { addressPoint, CustomerAddress, CustomerService, Me, signOut } from '@/lib/api';

export default function ProfileScreen() {
  const router = useRouter();
  const alert = useSheet();
  const notifications = usePushPermission();
  const [me, setMe] = useState<Me>();
  const [addresses, setAddresses] = useState<CustomerAddress[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [showAddAddress, setShowAddAddress] = useState(false);

  async function loadProfile() {
    try {
      const [profile, list] = await Promise.all([CustomerService.getMe(), CustomerService.getAddresses()]);
      setMe(profile);
      setAddresses(list);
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

  // Show the account only once it has loaded, so empty placeholders don't flash and then jump.
  if (loading) return <Loading />;

  return (
    <View style={styles.safe}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); loadProfile(); }} />
        }>
        {/* User Card */}
        <Animated.View entering={enter(0)} style={styles.userCard}>
          <View style={styles.userAvatar}>
            <Text style={styles.userInitial}>{me?.fullName?.charAt(0).toUpperCase()}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.userName}>{me?.fullName}</Text>
            <Text style={styles.userPhone}>{[me?.phone, me?.email].filter(Boolean).join(' • ')}</Text>
          </View>
        </Animated.View>

        {/* Saved Delivery Addresses */}
        <View style={styles.sectionHeaderRow}>
          <Text style={styles.sectionTitle}>Saved PG & Hostel Addresses</Text>
          <Tap style={styles.addAddrButton} onPress={() => setShowAddAddress(true)}>
            <Ionicons name="add-circle" size={16} color={colors.brand} />
            <Text style={styles.addAddrText}>Add New PG</Text>
          </Tap>
        </View>

        {addresses.length === 0 ? (
          <View style={styles.emptyAddressCard}>
            <Ionicons name="home-outline" size={32} color={colors.muted} />
            <Text style={styles.emptyAddrTitle}>No Saved PG Address</Text>
            <Text style={styles.emptyAddrSub}>Add your PG / Room number for seamless delivery.</Text>
          </View>
        ) : (
          addresses.map((addr, i) => (
            <Animated.View key={addr.id} entering={enter(i + 1)} style={styles.addressCard}>
              <View style={styles.addrHeaderRow}>
                <View style={styles.addrTypeBadge}>
                  <Text style={styles.addrTypeText}>
                    {addr.label || 'PG'} {addr.isDefault && '★ DEFAULT'}
                  </Text>
                </View>
              </View>

              {addr.pgName ? <Text style={styles.pgNameText}>{addr.pgName}</Text> : null}
              {addr.roomFlat ? (
                <Text style={styles.roomFlatText}>Room / Flat: {addr.roomFlat}</Text>
              ) : null}
              <Text style={styles.line1Text}>{addr.line1}</Text>
              {addr.landmark ? (
                <Text style={styles.landmarkText}>Landmark: {addr.landmark}</Text>
              ) : null}

              <View style={styles.localityRow}>
                <Ionicons name="location" size={13} color={colors.brand} />
                <Text style={styles.localityText}>
                  {addressPoint(addr) ? 'Location pinned' : 'No map pin — add this address again to order'}
                </Text>
              </View>
            </Animated.View>
          ))
        )}

        {/* App Info & Settings */}
        <ActionList
          entering={enter(addresses.length + 1)}
          style={styles.section}
          actions={[
            ...(notifications.permission === 'unsupported'
              ? []
              : [
                  {
                    icon: 'notifications-outline' as const,
                    title: 'Notifications',
                    subtitle:
                      notifications.permission === 'granted'
                        ? 'On · order updates, refunds and support replies'
                        : notifications.permission === 'denied'
                          ? 'Off · tap to turn on in Settings'
                          : 'Off · tap to get order updates',
                    onPress: () =>
                      notifications.permission === 'granted' ? Linking.openSettings() : notifications.enable(),
                  },
                ]),
            {
              icon: 'shield-checkmark-outline',
              title: 'Food Safety & FSSAI Standards',
              onPress: () => router.push('/food-safety'),
            },
            {
              icon: 'help-buoy-outline',
              title: 'Customer Support & Ticket',
              onPress: () => router.push('/support'),
            },
            {
              icon: 'document-text-outline',
              title: 'Cancellation & Skip Policy',
              onPress: () => router.push('/cancellation-policy'),
            },
            {
              icon: 'lock-closed-outline',
              title: 'Privacy policy',
              onPress: () => Linking.openURL(PRIVACY_URL),
            },
          ]}
        />

        <ActionList
          entering={enter(addresses.length + 2)}
          style={styles.section}
          actions={[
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

        <View style={{ height: 40 }} />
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

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  scroll: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  scrollContent: {
    padding: 16,
  },
  userCard: { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: colors.brandDark, borderRadius: radius.lg, padding: 18, marginBottom: 20, ...shadow },
  userAvatar: { width: 56, height: 56, borderRadius: 28, backgroundColor: colors.accentBright, alignItems: 'center', justifyContent: 'center' },
  userInitial: { fontSize: 24, fontWeight: '800', color: colors.brandDark },
  userName: { fontSize: 19, fontWeight: '800', color: colors.onDark },
  userPhone: { fontSize: 13, color: colors.onDarkMuted, marginTop: 3 },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.text,
  },
  addAddrButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  addAddrText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.brand,
  },
  emptyAddressCard: {
    backgroundColor: colors.card,
    padding: 24,
    borderRadius: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.line,
    marginBottom: 16,
  },
  emptyAddrTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
    marginTop: 6,
  },
  emptyAddrSub: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 2,
  },
  addressCard: { backgroundColor: colors.card, borderRadius: radius.lg, padding: 16, marginBottom: 12, ...shadow },
  addrHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  addrTypeBadge: {
    backgroundColor: colors.line,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  addrTypeText: {
    fontSize: 10,
    fontWeight: '800',
    color: colors.muted,
  },
  pgNameText: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.text,
  },
  roomFlatText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.brandDark,
    marginTop: 2,
  },
  line1Text: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 4,
  },
  landmarkText: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 2,
  },
  localityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 8,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: colors.bg,
  },
  localityText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.brand,
  },
  section: { marginTop: 14 },
});
