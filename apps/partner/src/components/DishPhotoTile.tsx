import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, radius, useSheet } from '@mealmate/ui';

import type { MenuItem } from '@/lib/api';
import { pickDishPhoto, removeDishPhoto, uploadDishPhoto } from '@/lib/dish-photo';
import { useSession } from '@/lib/session';

/** A dish's photo on the menu screen. Tap it to add, change or remove the photo customers see. */
export function DishPhotoTile({ item, onChanged }: { item: MenuItem; onChanged: (item: MenuItem) => unknown }) {
  const { request } = useSession();
  const alert = useSheet();
  const [busy, setBusy] = useState(false);

  async function run(action: () => Promise<MenuItem | null>, failure: string) {
    setBusy(true);
    try {
      const updated = await action();
      if (updated) await onChanged(updated);
    } catch (e) {
      alert(failure, (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function choose() {
    void run(async () => {
      const photo = await pickDishPhoto();
      return photo ? uploadDishPhoto(request, item.id, photo) : null;
    }, 'Photo not uploaded');
  }

  function open() {
    alert(
      item.imageUrl ? `Photo of ${item.name}` : `Add a photo of ${item.name}`,
      'Customers see it next to the dish. A clear, bright photo of the food itself works best.',
      [
        { text: item.imageUrl ? 'Choose a new photo' : 'Choose from photos', onPress: choose },
        ...(item.imageUrl
          ? [
              {
                text: 'Remove photo',
                style: 'destructive' as const,
                onPress: () => void run(() => removeDishPhoto(request, item.id), 'Photo not removed'),
              },
            ]
          : []),
        { text: 'Cancel', style: 'cancel' },
      ],
    );
  }

  return (
    <Pressable
      onPress={open}
      disabled={busy}
      accessibilityRole="button"
      accessibilityLabel={item.imageUrl ? `Change the photo of ${item.name}` : `Add a photo of ${item.name}`}
      style={({ pressed }) => [styles.tile, !item.imageUrl && styles.empty, pressed && styles.pressed]}
    >
      {item.imageUrl ? (
        <Image source={item.imageUrl} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} />
      ) : (
        <>
          <Ionicons name="camera-outline" size={22} color={colors.accent} />
          <Text style={styles.add}>Add photo</Text>
        </>
      )}
      {busy && (
        <View style={styles.busy}>
          <ActivityIndicator color={colors.onDark} />
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  tile: {
    width: 76,
    height: 76,
    borderRadius: radius.sm,
    overflow: 'hidden',
    backgroundColor: colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  empty: {
    backgroundColor: colors.accentSoft,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: colors.accentBright,
    gap: 2,
  },
  pressed: { opacity: 0.75 },
  add: { fontSize: 11, fontWeight: '800', color: colors.accent },
  busy: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(22, 33, 27, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
