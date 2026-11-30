import React, { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import Animated from 'react-native-reanimated';
import { ActionList, Card, colors, enter, Loading, radius, shadow } from '@mealmate/ui';
import { CustomerContent, CustomerService } from '@/lib/api';

export default function FoodSafetyScreen() {
  const router = useRouter();
  const [content, setContent] = useState<CustomerContent>();
  const [error, setError] = useState<string>();
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      setContent(await CustomerService.getContent());
      setError(undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load food safety standards');
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (!content) return <Loading error={error} />;
  const { fssaiLicenseNumber, intro, points } = content.foodSafety;

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} />}>
      <Animated.View entering={enter(0)} style={styles.hero}>
        <View style={styles.heroIcon}>
          <Ionicons name="shield-checkmark" size={26} color={colors.brandDark} />
        </View>
        <Text style={styles.heroTitle}>Safe, homestyle food</Text>
        {intro ? <Text style={styles.heroText}>{intro}</Text> : null}
        {fssaiLicenseNumber ? (
          <View style={styles.licence}>
            <Text style={styles.licenceLabel}>FSSAI Lic. No.</Text>
            <Text style={styles.licenceNumber}>{fssaiLicenseNumber}</Text>
          </View>
        ) : null}
      </Animated.View>

      {points.length > 0 && (
        <Card entering={enter(1)} style={styles.section}>
          <Text style={styles.sectionTitle}>Our standards</Text>
          {points.map((point, i) => (
            <View key={i} style={styles.pointRow}>
              <Ionicons name="checkmark-circle" size={18} color={colors.brand} style={styles.pointIcon} />
              <Text style={styles.pointText}>{point}</Text>
            </View>
          ))}
        </Card>
      )}

      <ActionList
        entering={enter(2)}
        style={styles.section}
        actions={[
          {
            icon: 'flag-outline',
            title: 'Report a food safety concern',
            subtitle: 'Raise a ticket with our support team',
            onPress: () => router.push('/support'),
          },
        ]}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, paddingBottom: 40 },
  hero: { backgroundColor: colors.brandDark, borderRadius: radius.lg, padding: 20, ...shadow },
  heroIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.accentBright,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  heroTitle: { fontSize: 20, fontWeight: '800', color: colors.onDark },
  heroText: { fontSize: 14, lineHeight: 20, color: colors.onDarkMuted, marginTop: 6 },
  licence: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    alignSelf: 'flex-start',
    marginTop: 14,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
  },
  licenceLabel: { fontSize: 12, fontWeight: '600', color: colors.onDarkMuted },
  licenceNumber: { fontSize: 13, fontWeight: '800', color: colors.onDark, letterSpacing: 0.5 },
  section: { marginTop: 14 },
  sectionTitle: { fontSize: 16, fontWeight: '800', color: colors.text },
  pointRow: { flexDirection: 'row', gap: 10 },
  pointIcon: { marginTop: 1 },
  pointText: { flex: 1, fontSize: 14, lineHeight: 20, color: colors.text },
});
