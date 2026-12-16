import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { Button, Card, colors, enter, Field, FormScrollView, Notice, radius, useSheet } from '@mealmate/ui';

import type { MenuItem } from '@/lib/api';
import { type DishPhoto, pickDishPhoto, uploadDishPhoto } from '@/lib/dish-photo';
import { useSession } from '@/lib/session';

export default function AddItemScreen() {
  const { request } = useSession();
  const alert = useSheet();
  const [photo, setPhoto] = useState<DishPhoto | null>(null);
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
    let item: MenuItem;
    try {
      item = await request<MenuItem>('/menu/items', {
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
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
      return;
    }
    if (photo) {
      try {
        await uploadDishPhoto(request, item.id, photo);
      } catch (e) {
        // The dish is saved either way; the photo can be added from the menu.
        alert('Dish added, photo not uploaded', `${(e as Error).message}\n\nTap the dish's photo square on your menu to try again.`);
      }
    }
    router.back();
  }

  async function choosePhoto() {
    try {
      const picked = await pickDishPhoto();
      if (picked) setPhoto(picked);
    } catch (e) {
      alert('Could not open that photo', (e as Error).message);
    }
  }

  return (
    <FormScrollView
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.content}
      automaticallyAdjustKeyboardInsets
    >
      {error && <Notice text={error} tone="danger" />}
      <Card entering={enter(0)} style={styles.photoCard}>
        <Pressable
          onPress={choosePhoto}
          accessibilityRole="button"
          accessibilityLabel={photo ? 'Change the dish photo' : 'Add a dish photo'}
          style={({ pressed }) => [styles.photo, !photo && styles.photoEmpty, pressed && styles.pressed]}
        >
          {photo ? (
            <Image source={photo.uri} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} />
          ) : (
            <>
              <Ionicons name="camera-outline" size={30} color={colors.accent} />
              <Text style={styles.photoTitle}>Add a dish photo</Text>
              <Text style={styles.photoHint}>Customers see it next to the dish. Optional.</Text>
            </>
          )}
        </Pressable>
        {photo && (
          <View style={styles.photoActions}>
            <Pressable hitSlop={8} onPress={choosePhoto}>
              <Text style={styles.photoAction}>Change photo</Text>
            </Pressable>
            <Pressable hitSlop={8} onPress={() => setPhoto(null)}>
              <Text style={[styles.photoAction, styles.photoRemove]}>Remove</Text>
            </Pressable>
          </View>
        )}
      </Card>
      <Card entering={enter(1)}>
        <Field label="Dish name" value={name} onChangeText={setName} placeholder="e.g. Rajma Chawal Bowl" />
        <Field label="Price (₹1 – ₹2000)" value={price} onChangeText={setPrice} keyboardType="decimal-pad" placeholder="99" />
        <Field label="Description" value={description} onChangeText={setDescription} multiline placeholder="What's in the meal?" />
      </Card>
      <Card entering={enter(2)}>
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
  photoCard: { gap: 12 },
  // Square, as customers see it.
  photo: {
    alignSelf: 'center',
    width: 200,
    height: 200,
    borderRadius: radius.md,
    overflow: 'hidden',
    backgroundColor: colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoEmpty: {
    width: '100%',
    height: 150,
    backgroundColor: colors.accentSoft,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: colors.accentBright,
    gap: 4,
  },
  pressed: { opacity: 0.8 },
  photoTitle: { fontSize: 15, fontWeight: '800', color: colors.accent },
  photoHint: { fontSize: 12, color: colors.muted },
  photoActions: { flexDirection: 'row', justifyContent: 'center', gap: 28 },
  photoAction: { fontSize: 14, fontWeight: '800', color: colors.brand },
  photoRemove: { color: colors.danger },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  switchLabel: { fontSize: 15, fontWeight: '700', color: colors.text },
  switchHint: { fontSize: 12, color: colors.muted, marginTop: 2 },
});
