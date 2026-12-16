import Ionicons from '@expo/vector-icons/Ionicons';
import * as Location from 'expo-location';
import { useState } from 'react';
import { Linking, StyleSheet, Switch, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { ActionList, Button, Card, colors, enter, Field, FormScrollView, type IconName, Loading, PRIVACY_URL, radius, shadow, useSheet, usePushPermission } from '@mealmate/ui';

import { DocumentsCard } from '@/components/DocumentsCard';
import type { Point, Profile } from '@/lib/api';
import { useSession } from '@/lib/session';
import { useResource } from '@/lib/use-resource';

type Editable = 'businessName' | 'contactEmail' | 'contactPhone';

const STATUS_TONE: Record<string, 'approved' | 'blocked'> = { approved: 'approved', rejected: 'blocked', suspended: 'blocked' };

export default function ProfileScreen() {
  const { request, signOut } = useSession();
  const alert = useSheet();
  const notifications = usePushPermission();
  const profile = useResource<Profile>('/profile');
  const [draft, setDraft] = useState<Partial<Record<Editable, string>>>({});
  const [addressDraft, setAddressDraft] = useState<string>();
  const [pin, setPin] = useState<Point>();
  const [locating, setLocating] = useState(false);
  const [saving, setSaving] = useState(false);

  if (!profile.data) return <Loading error={profile.error} />;

  const p = profile.data;
  const values: Record<Editable, string> = {
    businessName: draft.businessName ?? p.businessName,
    contactEmail: draft.contactEmail ?? p.contactEmail ?? '',
    contactPhone: draft.contactPhone ?? p.contactPhone ?? '',
  };
  const edit = (field: Editable) => (text: string) => setDraft((d) => ({ ...d, [field]: text }));
  const locationLocked = p.status === 'approved';
  const address = addressDraft ?? p.address ?? '';
  const savedPin = p.latitude !== null && p.longitude !== null ? { latitude: p.latitude, longitude: p.longitude } : undefined;
  const currentPin = pin ?? savedPin;

  async function patch(body: object) {
    setSaving(true);
    try {
      await request('/profile', { method: 'PATCH', body: JSON.stringify(body) });
      return true;
    } catch (e) {
      alert('Could not save', (e as Error).message);
      return false;
    } finally {
      await profile.reload();
      setSaving(false);
    }
  }

  async function saveDetails() {
    // The API rejects empty strings for optional fields, so send only filled ones.
    const body = Object.fromEntries(
      Object.entries(values)
        .map(([key, value]) => [key, value.trim()])
        .filter(([, value]) => value),
    );
    if (await patch(body)) setDraft({});
  }

  async function pinCurrentLocation() {
    setLocating(true);
    try {
      const { granted } = await Location.requestForegroundPermissionsAsync();
      if (!granted) {
        alert('Location access needed', 'Allow location access in Settings, or type your kitchen address.', [
          { text: 'Open Settings', onPress: () => Linking.openSettings() },
          { text: 'Cancel', style: 'cancel' },
        ]);
        return;
      }
      const { coords } = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      const point = { latitude: coords.latitude, longitude: coords.longitude };
      setPin(point);
      // Prefill the address from the pin so the partner only has to check it.
      if (!address.trim()) {
        const [place] = await Location.reverseGeocodeAsync(point).catch(() => []);
        if (place) {
          setAddressDraft(
            place.formattedAddress ??
              // `name` already carries the house number and street.
              [...new Set([place.name, place.district, place.city, place.postalCode])].filter(Boolean).join(', '),
          );
        }
      }
    } catch (e) {
      alert('Could not get your location', `${(e as Error).message}\nYou can type your kitchen address instead.`);
    } finally {
      setLocating(false);
    }
  }

  async function saveLocation() {
    // Without a GPS pin, place the typed address on the map (Android needs location permission to geocode).
    let location = currentPin;
    if (!location) {
      await Location.requestForegroundPermissionsAsync();
      const [match] = await Location.geocodeAsync(address.trim()).catch(() => []);
      if (!match) {
        alert('Address not found on the map', 'Add more detail (sector, city) or use your current location while at the kitchen.');
        return;
      }
      location = { latitude: match.latitude, longitude: match.longitude };
    }
    if (await patch({ address: address.trim(), location })) {
      setAddressDraft(undefined);
      setPin(undefined);
    }
  }

  function toggleOption(key: 'offersDelivery' | 'offersPickup') {
    profile.setData({ ...p, [key]: !p[key] });
    void patch({ [key]: !p[key] });
  }

  function confirmSignOut() {
    alert('Sign out?', 'You will stop seeing live orders on this device.', [
      { text: 'Sign out', style: 'destructive', onPress: signOut },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }

  function confirmDeleteAccount() {
    alert(
      'Delete your account?',
      'Your kitchen, menu and documents will be removed and you will be signed out. Past orders stay in MealMate records. This cannot be undone.',
      [
        {
          text: 'Delete account',
          style: 'destructive',
          onPress: async () => {
            try {
              await request('/profile', { method: 'DELETE' });
              signOut();
            } catch (e) {
              alert('Could not delete account', (e as Error).message);
            }
          },
        },
        { text: 'Cancel', style: 'cancel' },
      ],
    );
  }

  return (
    <FormScrollView contentContainerStyle={styles.content} automaticallyAdjustKeyboardInsets>
      <Animated.View entering={enter(0)} style={styles.hero}>
        <View style={styles.avatar}>
          <Text style={styles.avatarText}>{p.businessName.charAt(0).toUpperCase()}</Text>
        </View>
        <View style={styles.heroBody}>
          <Text style={styles.business}>{p.businessName}</Text>
          <Text style={styles.heroMeta}>{p.user.fullName ?? '—'} · {p.user.email}</Text>
          <Text style={[styles.status, styles[STATUS_TONE[p.status] ?? 'pending']]}>{p.status.replace('_', ' ')}</Text>
        </View>
      </Animated.View>

      <Card entering={enter(1)}>
        <SectionTitle icon="location" title="Kitchen location" />
        {locationLocked ? (
          <>
            <Text style={styles.body}>{p.address ?? '—'}</Text>
            <Text style={styles.verified}>✓ Verified by MealMate · contact support to change it</Text>
          </>
        ) : (
          <>
            <Text style={styles.hint}>
              Customers near this location can order from you. Type your full address, or use your current location while
              you are at the kitchen.
            </Text>
            <Field
              placeholder="e.g. B-14, Sector 62, Noida"
              value={address}
              onChangeText={setAddressDraft}
              autoCapitalize="words"
            />
            <Button
              title={currentPin ? 'Re-pin current location' : 'Use current location'}
              icon="locate"
              variant="secondary"
              loading={locating}
              onPress={pinCurrentLocation}
            />
            {currentPin && (
              <Text style={styles.hint}>
                📍 Pinned at {currentPin.latitude.toFixed(5)}, {currentPin.longitude.toFixed(5)}
              </Text>
            )}
            {(pin || addressDraft !== undefined) && (
              <Button title="Save location" disabled={address.trim().length < 5} loading={saving} onPress={saveLocation} />
            )}
          </>
        )}
      </Card>

      <Card entering={enter(2)}>
        <SectionTitle icon="options" title="Order options" />
        <Option
          label="Kitchen delivery"
          hint="You deliver the order; the customer pays the delivery fee."
          value={p.offersDelivery}
          onToggle={() => toggleOption('offersDelivery')}
        />
        <Option
          label="Self pickup"
          hint="The customer collects the order from your kitchen."
          value={p.offersPickup}
          onToggle={() => toggleOption('offersPickup')}
        />
      </Card>

      <Card entering={enter(3)}>
        <SectionTitle icon="storefront" title="Kitchen details" />
        <Field label="Business name" value={values.businessName} onChangeText={edit('businessName')} />
        <Field
          label="Contact email"
          value={values.contactEmail}
          onChangeText={edit('contactEmail')}
          keyboardType="email-address"
          autoCapitalize="none"
        />
        <Field label="Contact phone" value={values.contactPhone} onChangeText={edit('contactPhone')} keyboardType="phone-pad" />
        {Object.keys(draft).length > 0 && <Button title="Save changes" loading={saving} onPress={saveDetails} />}
      </Card>

      <DocumentsCard documents={p.documents} locked={locationLocked} onChanged={profile.reload} />

      <ActionList
        actions={[
          ...(notifications.permission === 'unsupported'
            ? []
            : [
                {
                  icon: 'notifications-outline' as const,
                  title: 'Notifications',
                  subtitle:
                    notifications.permission === 'granted'
                      ? 'On · new and cancelled orders'
                      : notifications.permission === 'denied'
                        ? 'Off · tap to turn on in Settings, or you may miss orders'
                        : 'Off · tap to hear about new orders',
                  onPress: () =>
                    notifications.permission === 'granted' ? Linking.openSettings() : notifications.enable(),
                },
              ]),
          { icon: 'lock-closed-outline', title: 'Privacy policy', onPress: () => Linking.openURL(PRIVACY_URL) },
          { icon: 'log-out-outline', title: 'Sign out', subtitle: 'Stop live orders on this device', onPress: confirmSignOut },
          {
            icon: 'trash-outline',
            title: 'Delete account',
            subtitle: 'Remove your kitchen, menu and documents',
            danger: true,
            onPress: confirmDeleteAccount,
          },
        ]}
      />
    </FormScrollView>
  );
}

function SectionTitle({ icon, title }: { icon: IconName; title: string }) {
  return (
    <View style={styles.sectionTitle}>
      <View style={styles.sectionIcon}>
        <Ionicons name={icon} size={16} color={colors.brand} />
      </View>
      <Text style={styles.sectionText}>{title}</Text>
    </View>
  );
}

function Option({ label, hint, value, onToggle }: { label: string; hint: string; value: boolean; onToggle: () => void }) {
  return (
    <View style={styles.option}>
      <View style={styles.optionText}>
        <Text style={styles.optionLabel}>{label}</Text>
        <Text style={styles.hint}>{hint}</Text>
      </View>
      <Switch value={value} onValueChange={onToggle} trackColor={{ true: colors.brand }} />
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 14 },
  hero: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: colors.brandDark,
    borderRadius: radius.lg + 4,
    padding: 18,
    ...shadow,
  },
  avatar: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: colors.accentBright,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { fontSize: 26, fontWeight: '800', color: colors.brandDark },
  heroBody: { flex: 1, gap: 4 },
  business: { fontSize: 20, fontWeight: '800', color: colors.onDark },
  heroMeta: { fontSize: 13, color: colors.onDarkMuted },
  status: {
    alignSelf: 'flex-start',
    fontSize: 12,
    fontWeight: '800',
    textTransform: 'capitalize',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.pill,
    overflow: 'hidden',
    marginTop: 2,
  },
  approved: { backgroundColor: colors.brandSoft, color: colors.brand },
  pending: { backgroundColor: colors.accentSoft, color: colors.accent },
  blocked: { backgroundColor: colors.dangerSoft, color: colors.danger },
  sectionTitle: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sectionIcon: {
    width: 28,
    height: 28,
    borderRadius: radius.sm,
    backgroundColor: colors.brandSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionText: { fontSize: 17, fontWeight: '800', color: colors.text },
  body: { fontSize: 15, color: colors.text },
  verified: { fontSize: 13, fontWeight: '700', color: colors.brand },
  hint: { fontSize: 13, color: colors.muted, lineHeight: 18 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  optionText: { flex: 1, gap: 2 },
  optionLabel: { fontSize: 15, fontWeight: '700', color: colors.text },
});
