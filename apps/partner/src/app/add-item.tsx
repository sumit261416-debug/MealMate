import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Switch, Text, View } from 'react-native';
import { Button, Card, colors, enter, Field, FormScrollView, Notice } from '@mealmate/ui';

import { useSession } from '@/lib/session';

export default function AddItemScreen() {
  const { request } = useSession();
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [description, setDescription] = useState('');
  const [capacity, setCapacity] = useState('');
  const [allergens, setAllergens] = useState('');
  const [isVeg, setIsVeg] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const valid = name.trim().length >= 2 && Number(price) >= 1 && Number(price) <= 2000;

  async function save() {
    setBusy(true);
    setError(undefined);
    try {
      await request('/menu/items', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          pricePaise: Math.round(Number(price) * 100),
          description: description.trim() || undefined,
          dailyCapacity: capacity ? Number(capacity) : undefined,
          allergens: allergens.trim() || undefined,
          isVeg,
        }),
      });
      router.back();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <FormScrollView
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.content}
      automaticallyAdjustKeyboardInsets
    >
      {error && <Notice text={error} tone="danger" />}
      <Card entering={enter(0)}>
        <Field label="Dish name" value={name} onChangeText={setName} placeholder="e.g. Rajma Chawal Bowl" />
        <Field label="Price (₹1 – ₹2000)" value={price} onChangeText={setPrice} keyboardType="decimal-pad" placeholder="99" />
        <Field label="Description" value={description} onChangeText={setDescription} multiline placeholder="What's in the meal?" />
      </Card>
      <Card entering={enter(1)}>
        <Field label="Daily capacity (optional)" value={capacity} onChangeText={setCapacity} keyboardType="number-pad" placeholder="40" />
        <Field label="Allergens (optional)" value={allergens} onChangeText={setAllergens} placeholder="Dairy, Gluten" />
        <View style={styles.switchRow}>
          <View>
            <Text style={styles.switchLabel}>Vegetarian</Text>
            <Text style={styles.switchHint}>Shown with a green or red mark</Text>
          </View>
          <Switch value={isVeg} onValueChange={setIsVeg} trackColor={{ true: colors.brand }} />
        </View>
      </Card>
      <Button title="Add to menu" icon="add-circle" disabled={!valid} loading={busy} onPress={save} />
    </FormScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 14 },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  switchLabel: { fontSize: 15, fontWeight: '700', color: colors.text },
  switchHint: { fontSize: 12, color: colors.muted, marginTop: 2 },
});
