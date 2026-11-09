import Ionicons from '@expo/vector-icons/Ionicons';
import { router, type Href } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import { Button, Card, colors, enter, Notice, radius, useSheet } from '@mealmate/ui';

import type { Dashboard } from '@/lib/api';
import { useSession } from '@/lib/session';

/** Shown until the kitchen is approved: setup checklist, then review status. */
export function OnboardingCard({
  partner,
  dishCount,
  hasFssai,
  onSubmitted,
}: {
  partner: Dashboard['partner'];
  dishCount: number;
  hasFssai: boolean;
  onSubmitted: () => Promise<unknown>;
}) {
  const { request } = useSession();
  const alert = useSheet();
  const [busy, setBusy] = useState(false);

  if (partner.status === 'suspended') {
    return (
      <Notice
        tone="danger"
        text="Your kitchen is suspended and hidden from customers. Contact MealMate support to reactivate it."
      />
    );
  }
  if (partner.status !== 'draft' && partner.status !== 'rejected') {
    return (
      <Notice
        tone="warn"
        text="Your kitchen is under review. MealMate is verifying your location and menu — you can take orders once approved."
      />
    );
  }

  const hasLocation = partner.latitude !== null;
  const ready = hasLocation && dishCount > 0 && hasFssai;

  async function submit() {
    setBusy(true);
    try {
      await request('/profile/submit', { method: 'POST' });
      await onSubmitted();
    } catch (e) {
      alert('Could not submit', (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card entering={enter()}>
      <Text style={styles.title}>Get your kitchen live</Text>
      {partner.rejectionReason && (
        <Notice tone="danger" text={`Not approved: ${partner.rejectionReason}. Fix this and submit again.`} />
      )}
      <Step done={hasLocation} label="Pin your kitchen location" href="/profile" />
      <Step done={dishCount > 0} label="Add your first dish" href="/add-item" />
      <Step done={hasFssai} label="Upload your FSSAI certificate" href="/profile" />
      <Button title="Submit for review" icon="send" disabled={!ready} loading={busy} onPress={submit} />
    </Card>
  );
}

function Step({ done, label, href }: { done: boolean; label: string; href: Href }) {
  return (
    <Pressable style={[styles.step, done && styles.stepDone]} onPress={() => router.navigate(href)}>
      <Ionicons name={done ? 'checkmark-circle' : 'ellipse-outline'} size={22} color={done ? colors.brand : colors.muted} />
      <Text style={[styles.stepLabel, done && styles.stepLabelDone]}>{label}</Text>
      {!done && <Ionicons name="chevron-forward" size={18} color={colors.muted} />}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 18, fontWeight: '800', color: colors.text },
  step: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: radius.md,
    backgroundColor: colors.bg,
  },
  stepDone: { backgroundColor: colors.brandSoft },
  stepLabel: { flex: 1, fontSize: 15, fontWeight: '700', color: colors.text },
  stepLabelDone: { color: colors.brand },
});
