import Ionicons from '@expo/vector-icons/Ionicons';
import Constants from 'expo-constants';
import * as Location from 'expo-location';
import { router, type Href } from 'expo-router';
import { useState } from 'react';
import { Linking, RefreshControl, StyleSheet, Switch, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';
import {
  ActionList,
  Button,
  Card,
  colors,
  enter,
  Field,
  FormScrollView,
  type IconName,
  Loading,
  PRIVACY_URL,
  radius,
  shadow,
  Tap,
  useSheet,
  usePushPermission,
  useVoiceAlerts,
} from '@mealmate/ui';

import { DocumentsCard } from '@/components/DocumentsCard';
import type { Dashboard, Point, Profile } from '@/lib/api';
import { useSession } from '@/lib/session';
import { useResource } from '@/lib/use-resource';

type Editable = 'businessName' | 'contactEmail' | 'contactPhone';

/** How the kitchen's review status reads on the profile card. */
const STATUS: Record<string, { label: string; icon: IconName; tone: 'approved' | 'pending' | 'blocked' }> = {
  draft: { label: 'Setup pending', icon: 'construct', tone: 'pending' },
  submitted: { label: 'Submitted for review', icon: 'time', tone: 'pending' },
  under_review: { label: 'Under review', icon: 'time', tone: 'pending' },
  approved: { label: 'Verified kitchen', icon: 'shield-checkmark', tone: 'approved' },
  rejected: { label: 'Needs changes', icon: 'alert-circle', tone: 'blocked' },
  suspended: { label: 'Paused by MealMate', icon: 'pause-circle', tone: 'blocked' },
};

function initials(name: string) {
  const parts = name.replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? 'K') + (parts[1]?.[0] ?? '')).toUpperCase();
}

function formatPhone(phone: string | null | undefined) {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, '').slice(-10);
  return digits.length === 10 ? `+91 ${digits.slice(0, 5)} ${digits.slice(5)}` : phone;
}

export default function ProfileScreen() {
  const { request, signOut } = useSession();
  const alert = useSheet();
  const notifications = usePushPermission();
  const voice = useVoiceAlerts();
  const profile = useResource<Profile>('/profile');
  const dashboard = useResource<Dashboard>('/dashboard');
  const [refreshing, setRefreshing] = useState(false);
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

  const status = STATUS[p.status] ?? STATUS.draft!;
  const phone = formatPhone(p.contactPhone ?? p.user.phone);
  const stats = dashboard.data;
  const hasDoc = (type: 'fssai' | 'id_proof') => p.documents.some((doc) => doc.docType === type);
  const steps = [
    { done: !!savedPin && !!p.address, label: 'Pin your kitchen location', hint: 'So nearby customers can find you' },
    { done: hasDoc('fssai'), label: 'Upload FSSAI certificate', hint: 'Required to sell food' },
    { done: hasDoc('id_proof'), label: 'Upload owner ID proof', hint: 'Aadhaar, PAN or driving licence' },
    { done: (stats?.dishCount ?? 0) > 0, label: 'Add dishes to your menu', hint: 'Scan your menu card to add them fast' },
  ];
  const doneSteps = steps.filter((step) => step.done).length;
  const notificationsOn = notifications.permission === 'granted';

  const quickActions: { icon: IconName; label: string; tint: string; bg: string; onPress: () => void }[] = [
    { icon: 'restaurant-outline', label: 'Menu', tint: colors.brand, bg: colors.brandSoft, onPress: () => router.navigate('/menu' as Href) },
    { icon: 'calendar-outline', label: 'Meal plans', tint: colors.accent, bg: colors.accentSoft, onPress: () => router.push('/subscriptions') },
    { icon: 'wallet-outline', label: 'Payouts', tint: '#2563eb', bg: '#e6efff', onPress: () => router.navigate('/payouts' as Href) },
    {
      icon: notificationsOn ? 'notifications' : 'notifications-off-outline',
      label: notificationsOn ? 'Alerts on' : 'Turn on alerts',
      tint: notificationsOn ? '#7c3aed' : colors.danger,
      bg: notificationsOn ? '#f1eaff' : colors.dangerSoft,
      onPress: () => (notificationsOn ? Linking.openSettings() : notifications.enable()),
    },
  ];

  async function refresh() {
    setRefreshing(true);
    await Promise.all([profile.reload(), dashboard.reload()]);
    setRefreshing(false);
  }

  return (
    <FormScrollView
      contentContainerStyle={styles.content}
      automaticallyAdjustKeyboardInsets
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.brand} colors={[colors.brand]} />}
    >
      {/* Kitchen card */}
      <Animated.View entering={enter(0)} style={styles.hero}>
        <View style={styles.heroGlow} />
        <View style={styles.heroTop}>
          <View style={styles.avatarRing}>
            <View style={styles.avatar}>
              <Text style={styles.avatarText}>{initials(p.businessName)}</Text>
            </View>
          </View>
          <View style={styles.heroText}>
            <Text style={styles.business} numberOfLines={2}>
              {p.businessName}
            </Text>
            {p.user.fullName && (
              <View style={styles.contactRow}>
                <Ionicons name="person-outline" size={13} color={colors.onDarkMuted} />
                <Text style={styles.contact} numberOfLines={1}>
                  {p.user.fullName}
                </Text>
              </View>
            )}
            {(p.contactEmail ?? p.user.email) && (
              <View style={styles.contactRow}>
                <Ionicons name="mail-outline" size={13} color={colors.onDarkMuted} />
                <Text style={styles.contact} numberOfLines={1}>
                  {p.contactEmail ?? p.user.email}
                </Text>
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
        <View style={[styles.statusPill, styles[`${status.tone}Pill`]]}>
          <Ionicons name={status.icon} size={13} color={styles[`${status.tone}Text`].color} />
          <Text style={[styles.statusText, styles[`${status.tone}Text`]]}>{status.label}</Text>
        </View>
        <View style={styles.statsRow}>
          <Stat value={stats?.counts.todayMealsCount} label="Meals today" />
          <View style={styles.statDivider} />
          <Stat value={stats?.dishCount} label="Dishes" />
          <View style={styles.statDivider} />
          <Stat value={stats?.counts.activeSubscriptions} label="Meal plans" />
        </View>
      </Animated.View>

      {/* Quick actions */}
      <Animated.View entering={enter(1)} style={styles.quickGrid}>
        {quickActions.map((action) => (
          <Tap key={action.label} style={styles.quickTile} onPress={action.onPress} accessibilityRole="button">
            <View style={[styles.quickIcon, { backgroundColor: action.bg }]}>
              <Ionicons name={action.icon} size={20} color={action.tint} />
            </View>
            <Text style={styles.quickLabel} numberOfLines={1}>
              {action.label}
            </Text>
          </Tap>
        ))}
      </Animated.View>

      {/* Setup checklist, until MealMate approves the kitchen */}
      {p.status !== 'approved' && (
        <Animated.View entering={enter(2)}>
          <Text style={styles.groupLabel}>Kitchen setup</Text>
          <Card>
            <View style={styles.setupHead}>
              <Text style={styles.setupTitle}>
                {doneSteps === steps.length ? 'All set — we are reviewing your kitchen' : `${doneSteps} of ${steps.length} steps done`}
              </Text>
              <Text style={styles.setupPercent}>{Math.round((doneSteps / steps.length) * 100)}%</Text>
            </View>
            <View style={styles.progressTrack}>
              <View style={[styles.progressFill, { width: `${(doneSteps / steps.length) * 100}%` }]} />
            </View>
            {p.status === 'rejected' && (
              <Text style={styles.rejected}>MealMate asked for changes. Fix the steps below and save again.</Text>
            )}
            {steps.map((step) => (
              <View key={step.label} style={styles.step}>
                <View style={[styles.stepIcon, step.done && styles.stepIconDone]}>
                  <Ionicons name={step.done ? 'checkmark' : 'ellipse-outline'} size={14} color={step.done ? colors.onDark : colors.muted} />
                </View>
                <View style={styles.stepBody}>
                  <Text style={[styles.stepLabel, step.done && styles.stepLabelDone]}>{step.label}</Text>
                  {!step.done && <Text style={styles.hint}>{step.hint}</Text>}
                </View>
              </View>
            ))}
          </Card>
        </Animated.View>
      )}

      {/* Kitchen */}
      <Animated.View entering={enter(3)} style={styles.group}>
        <Text style={styles.groupLabel}>Kitchen</Text>
        <Card>
          <SectionTitle icon="location" title="Kitchen location" />
          {locationLocked ? (
            <>
              <Text style={styles.body}>{p.address ?? '—'}</Text>
              <View style={styles.verifiedRow}>
                <Ionicons name="shield-checkmark" size={14} color={colors.brand} />
                <Text style={styles.verified}>Verified by MealMate · contact support to change it</Text>
              </View>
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
                <View style={styles.verifiedRow}>
                  <Ionicons name="location" size={14} color={colors.brand} />
                  <Text style={styles.hint}>
                    Pinned at {currentPin.latitude.toFixed(5)}, {currentPin.longitude.toFixed(5)}
                  </Text>
                </View>
              )}
              {(pin || addressDraft !== undefined) && (
                <Button title="Save location" disabled={address.trim().length < 5} loading={saving} onPress={saveLocation} />
              )}
            </>
          )}
        </Card>

        <Card>
          <SectionTitle icon="bicycle" title="How customers get food" />
          <Option
            icon="bicycle-outline"
            label="Kitchen delivery"
            hint="You deliver the order; the customer pays the delivery fee."
            value={p.offersDelivery}
            onToggle={() => toggleOption('offersDelivery')}
          />
          <View style={styles.divider} />
          <Option
            icon="bag-handle-outline"
            label="Self pickup"
            hint="The customer collects the order from your kitchen."
            value={p.offersPickup}
            onToggle={() => toggleOption('offersPickup')}
          />
          {!p.offersDelivery && !p.offersPickup && (
            <Text style={styles.rejected}>Turn on at least one, or customers can't order from you.</Text>
          )}
        </Card>

        <Card>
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
      </Animated.View>

      {/* Documents */}
      <Animated.View entering={enter(4)}>
        <DocumentsCard documents={p.documents} locked={locationLocked} onChanged={profile.reload} />
      </Animated.View>

      {/* Alerts */}
      {notifications.permission !== 'unsupported' && (
        <Animated.View entering={enter(5)}>
          <Text style={styles.groupLabel}>Order alerts</Text>
          <ActionList
            actions={[
              {
                icon: 'notifications-outline',
                title: 'Notifications',
                subtitle: notificationsOn
                  ? 'On · new and cancelled orders'
                  : notifications.permission === 'denied'
                    ? 'Off · tap to turn on in Settings, or you may miss orders'
                    : 'Off · tap to hear about new orders',
                onPress: () => (notificationsOn ? Linking.openSettings() : notifications.enable()),
              },
              ...(voice.supported
                ? [
                    {
                      icon: 'volume-high-outline' as const,
                      title: 'Voice alerts',
                      subtitle: voice.enabled
                        ? 'On · "Naya order aaya hai" bolkar batayega'
                        : 'Off · naye order par sirf ringtone bajegi',
                      toggle: { value: voice.enabled, onChange: (on: boolean) => void voice.setEnabled(on) },
                    },
                  ]
                : []),
            ]}
          />
        </Animated.View>
      )}

      {/* Account */}
      <Animated.View entering={enter(6)}>
        <Text style={styles.groupLabel}>Account</Text>
        <ActionList
          actions={[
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
      </Animated.View>

      <View style={styles.footer}>
        <Text style={styles.footerBrand}>
          Meal<Text style={{ color: colors.accent }}>Mate</Text> <Text style={styles.footerTag}>Partner</Text>
        </Text>
        <Text style={styles.footerText}>Version {Constants.expoConfig?.version ?? '1.0.0'} · Ghar ka khana, roz</Text>
      </View>
    </FormScrollView>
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

function Option({
  icon,
  label,
  hint,
  value,
  onToggle,
}: {
  icon: IconName;
  label: string;
  hint: string;
  value: boolean;
  onToggle: () => void;
}) {
  return (
    <View style={styles.option}>
      <View style={[styles.optionIcon, value && styles.optionIconOn]}>
        <Ionicons name={icon} size={18} color={value ? colors.brand : colors.muted} />
      </View>
      <View style={styles.optionText}>
        <Text style={styles.optionLabel}>{label}</Text>
        <Text style={styles.hint}>{hint}</Text>
      </View>
      <Switch value={value} onValueChange={onToggle} trackColor={{ true: colors.brand, false: colors.line }} thumbColor={colors.card} />
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 32, gap: 18 },
  group: { gap: 12 },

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
  avatarRing: { padding: 3, borderRadius: 36, borderWidth: 2, borderColor: 'rgba(245, 158, 11, 0.55)' },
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
  business: { fontSize: 20, fontWeight: '900', color: colors.onDark, marginBottom: 2 },
  contactRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  contact: { flex: 1, fontSize: 13, color: colors.onDarkMuted },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    marginTop: 14,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
  },
  statusText: { fontSize: 12, fontWeight: '800' },
  approvedPill: { backgroundColor: colors.brandSoft },
  pendingPill: { backgroundColor: colors.accentSoft },
  blockedPill: { backgroundColor: colors.dangerSoft },
  approvedText: { color: colors.brand },
  pendingText: { color: colors.accent },
  blockedText: { color: colors.danger },
  statsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 14,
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

  groupLabel: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.muted,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    marginBottom: 8,
    marginLeft: 4,
  },

  setupHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  setupTitle: { flex: 1, fontSize: 15, fontWeight: '800', color: colors.text },
  setupPercent: { fontSize: 14, fontWeight: '900', color: colors.brand },
  progressTrack: { height: 8, borderRadius: 4, backgroundColor: colors.brandSoft, overflow: 'hidden' },
  progressFill: { height: 8, borderRadius: 4, backgroundColor: colors.brand },
  step: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  stepIcon: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: colors.line,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  stepIconDone: { backgroundColor: colors.brand, borderColor: colors.brand },
  stepBody: { flex: 1, gap: 1 },
  stepLabel: { fontSize: 14.5, fontWeight: '700', color: colors.text },
  stepLabelDone: { color: colors.muted, textDecorationLine: 'line-through' },
  rejected: { fontSize: 13, fontWeight: '700', color: colors.danger, lineHeight: 18 },

  sectionTitle: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sectionIcon: {
    width: 28,
    height: 28,
    borderRadius: radius.sm,
    backgroundColor: colors.brandSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionText: { fontSize: 16, fontWeight: '800', color: colors.text },
  body: { fontSize: 15, color: colors.text, lineHeight: 21 },
  verifiedRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  verified: { flex: 1, fontSize: 13, fontWeight: '700', color: colors.brand },
  hint: { fontSize: 13, color: colors.muted, lineHeight: 18 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  optionIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionIconOn: { backgroundColor: colors.brandSoft },
  optionText: { flex: 1, gap: 2 },
  optionLabel: { fontSize: 15, fontWeight: '700', color: colors.text },
  divider: { height: 1, backgroundColor: colors.line },

  footer: { alignItems: 'center', gap: 2, marginTop: 4 },
  footerBrand: { fontSize: 16, fontWeight: '900', color: colors.brandDark },
  footerTag: { fontSize: 13, fontWeight: '800', color: colors.muted },
  footerText: { fontSize: 12, color: colors.muted },
});
