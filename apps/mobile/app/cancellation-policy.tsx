import React, { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { ActionList, Card, colors, enter, Loading, radius } from '@mealmate/ui';
import { CustomerContent, CustomerService, MealSlot } from '@/lib/api';

function formatDuration(minutes: number) {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  const label = `${hours} ${hours === 1 ? 'hour' : 'hours'}`;
  return rest ? `${label} ${rest} min` : label;
}

function formatCutoff(slot: MealSlot) {
  const time = new Date(2000, 0, 1, slot.cutoffHour, slot.cutoffMinute).toLocaleTimeString('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
  });
  return `${time} ${slot.cutoffPrevDay ? 'the day before' : 'same day'}`;
}

export default function CancellationPolicyScreen() {
  const router = useRouter();
  const [content, setContent] = useState<CustomerContent>();
  const [slots, setSlots] = useState<MealSlot[]>([]);
  const [error, setError] = useState<string>();
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const [data, mealSlots] = await Promise.all([CustomerService.getContent(), CustomerService.getMealSlots()]);
      setContent(data);
      setSlots(mealSlots);
      setError(undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load the cancellation policy');
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (!content) return <Loading error={error} />;
  const { intro, points } = content.cancellation;
  const { cancellationCutoffMinutes, refundWindowHours } = content.policy;

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} />}>
      {intro ? <Text style={styles.intro}>{intro}</Text> : null}

      <Card entering={enter(0)}>
        <Text style={styles.sectionTitle}>Key timings</Text>
        <View style={styles.factRow}>
          <View style={styles.factIcon}>
            <Ionicons name="time-outline" size={18} color={colors.brand} />
          </View>
          <View style={styles.factBody}>
            <Text style={styles.factLabel}>Cancellation window</Text>
            <Text style={styles.factValue}>
              Up to {formatDuration(cancellationCutoffMinutes)} before the meal slot&apos;s order cut-off
            </Text>
          </View>
        </View>
        <View style={styles.factRow}>
          <View style={styles.factIcon}>
            <Ionicons name="wallet-outline" size={18} color={colors.brand} />
          </View>
          <View style={styles.factBody}>
            <Text style={styles.factLabel}>Refund window</Text>
            <Text style={styles.factValue}>
              {refundWindowHours} {refundWindowHours === 1 ? 'hour' : 'hours'}
            </Text>
          </View>
        </View>
      </Card>

      {slots.length > 0 && (
        <Card entering={enter(1)} style={styles.section}>
          <Text style={styles.sectionTitle}>Order cut-offs</Text>
          {slots.map((slot) => (
            <View key={slot.id} style={styles.slotRow}>
              <Text style={styles.slotName}>{slot.displayName}</Text>
              <Text style={styles.slotTime}>{formatCutoff(slot)}</Text>
            </View>
          ))}
        </Card>
      )}

      {points.length > 0 && (
        <Card entering={enter(2)} style={styles.section}>
          <Text style={styles.sectionTitle}>Policy</Text>
          {points.map((point, i) => (
            <View key={i} style={styles.pointRow}>
              <View style={styles.bullet} />
              <Text style={styles.pointText}>{point}</Text>
            </View>
          ))}
        </Card>
      )}

      <ActionList
        entering={enter(3)}
        style={styles.section}
        actions={[
          {
            icon: 'help-buoy-outline',
            title: 'Need to cancel or skip a meal?',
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
  intro: { fontSize: 14, lineHeight: 20, color: colors.muted, marginBottom: 14 },
  section: { marginTop: 14 },
  sectionTitle: { fontSize: 16, fontWeight: '800', color: colors.text },
  factRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  factIcon: {
    width: 36,
    height: 36,
    borderRadius: radius.sm,
    backgroundColor: colors.brandSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  factBody: { flex: 1 },
  factLabel: { fontSize: 12, fontWeight: '600', color: colors.muted },
  factValue: { fontSize: 14, fontWeight: '700', color: colors.text, marginTop: 2 },
  slotRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 4,
    borderTopWidth: 1,
    borderTopColor: colors.line,
    paddingTop: 10,
  },
  slotName: { fontSize: 14, fontWeight: '700', color: colors.text },
  slotTime: { fontSize: 14, color: colors.muted },
  pointRow: { flexDirection: 'row', gap: 10 },
  bullet: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.accent, marginTop: 7 },
  pointText: { flex: 1, fontSize: 14, lineHeight: 20, color: colors.text },
});
