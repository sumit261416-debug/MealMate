import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type TextInputProps } from 'react-native';
import { Button, Card, colors, enter, Field, FormScrollView, Notice, radius, useSheet } from '@mealmate/ui';

import type { MenuItem } from '@/lib/api';
import { type DishPhoto, pickDishPhoto, readDishPhotoDetails, uploadDishPhoto } from '@/lib/dish-photo';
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
  // Reading the photo fills only what the partner hasn't typed or chosen yet.
  const [reading, setReading] = useState(false);
  const [readNote, setReadNote] = useState<{ text: string; ok: boolean }>();
  const vegChosen = useRef(false);

  const priceOk = Number(price) >= 1 && Number(price) <= 2000;
  const valid = name.trim().length >= 2 && priceOk;
  const missing =
    name.trim().length < 2 ? 'Add the dish name to continue.' : price ? 'Price must be between ₹1 and ₹2000.' : 'Add a price to continue.';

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
    // Opened from a link or notification, there is no screen to go back to.
    if (router.canGoBack()) router.back();
    else router.replace('/menu');
  }

  async function choosePhoto() {
    try {
      const picked = await pickDishPhoto();
      if (picked) {
        setPhoto(picked);
        void fillFromPhoto(picked);
      }
    } catch (e) {
      alert('Could not open that photo', (e as Error).message);
    }
  }

  async function fillFromPhoto(picked: DishPhoto) {
    setReading(true);
    setReadNote(undefined);
    try {
      const found = await readDishPhotoDetails(request, picked);
      const keep = (typed: string, value: string | null) => (typed.trim() || !value ? typed : value);
      setName((typed) => keep(typed, found.name));
      setDescription((typed) => keep(typed, found.description));
      setAllergens((typed) => keep(typed, found.allergens));
      setPrice((typed) => keep(typed, found.pricePaise ? String(found.pricePaise / 100) : null));
      if (found.isVeg !== null && !vegChosen.current) setIsVeg(found.isVeg);
      setReadNote({ text: 'Filled in from the photo. Check the details before adding.', ok: true });
    } catch (e) {
      setReadNote({ text: (e as Error).message, ok: false });
    } finally {
      setReading(false);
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
              <Text style={styles.photoHint}>We'll fill in the dish details from it. Optional.</Text>
            </>
          )}
        </Pressable>
        {reading && (
          <View style={styles.readRow}>
            <ActivityIndicator size="small" color={colors.brand} />
            <Text style={styles.readText}>Reading the photo to fill in the details…</Text>
          </View>
        )}
        {!reading && readNote && (
          <View style={[styles.readRow, readNote.ok ? styles.readOk : styles.readFailed]}>
            <Ionicons
              name={readNote.ok ? 'sparkles' : 'information-circle-outline'}
              size={16}
              color={readNote.ok ? colors.brand : colors.muted}
            />
            <Text style={styles.readText}>{readNote.text}</Text>
          </View>
        )}
        {photo && (
          <View style={styles.photoActions}>
            <Pressable hitSlop={8} onPress={choosePhoto}>
              <Text style={styles.photoAction}>Change photo</Text>
            </Pressable>
            <Pressable
              hitSlop={8}
              onPress={() => {
                setPhoto(null);
                setReadNote(undefined);
              }}
            >
              <Text style={[styles.photoAction, styles.photoRemove]}>Remove</Text>
            </Pressable>
          </View>
        )}
      </Card>
      <Card entering={enter(1)}>
        <Text style={styles.section}>Dish details</Text>
        <Field label="Dish name" value={name} onChangeText={setName} placeholder="e.g. Rajma Chawal Bowl" maxLength={80} />
        <Field
          label="Description"
          value={description}
          onChangeText={setDescription}
          multiline
          maxLength={300}
          placeholder="What's in the meal? e.g. 4 rotis, dal, sabzi, salad"
        />
      </Card>
      <Card entering={enter(2)}>
        <Text style={styles.section}>Price & quantity</Text>
        <View style={styles.row}>
          <AffixField label="Price" prefix="₹" value={price} onChangeText={setPrice} keyboardType="decimal-pad" placeholder="99" />
          <AffixField label="Daily capacity" suffix="/day" value={capacity} onChangeText={setCapacity} keyboardType="number-pad" placeholder="40" />
        </View>
        <Text style={styles.hint}>Price ₹1 – ₹2000. Leave capacity empty if there's no daily limit.</Text>
      </Card>
      <Card entering={enter(3)}>
        <Text style={styles.section}>Food type</Text>
        <View style={styles.row}>
          {([true, false] as const).map((veg) => (
            <Pressable
              key={String(veg)}
              onPress={() => {
                vegChosen.current = true;
                setIsVeg(veg);
              }}
              accessibilityRole="radio"
              accessibilityState={{ selected: isVeg === veg }}
              style={[styles.typeTile, isVeg === veg && (veg ? styles.typeVeg : styles.typeNonVeg)]}
            >
              <View style={[styles.vegMark, { borderColor: veg ? colors.brand : colors.danger }]}>
                <View style={[styles.vegDot, { backgroundColor: veg ? colors.brand : colors.danger }]} />
              </View>
              <Text style={[styles.typeText, isVeg === veg && { color: veg ? colors.brand : colors.danger }]}>
                {veg ? 'Veg' : 'Non-veg'}
              </Text>
            </Pressable>
          ))}
        </View>
        <Field label="Allergens (optional)" value={allergens} onChangeText={setAllergens} placeholder="Dairy, Gluten" />
      </Card>
      {!valid && <Text style={styles.missing}>{missing}</Text>}
      <Button title="Add to menu" icon="add-circle" disabled={!valid || reading} loading={busy} onPress={save} />
    </FormScrollView>
  );
}

/** A short input with a unit before or after the number, e.g. ₹ 99 or 40 /day. */
function AffixField({ label, prefix, suffix, ...input }: TextInputProps & { label: string; prefix?: string; suffix?: string }) {
  return (
    <View style={styles.affixField}>
      <Field label={label} {...input} style={[prefix && styles.withPrefix, suffix && styles.withSuffix]} />
      {prefix && <Text style={[styles.affix, styles.prefix]}>{prefix}</Text>}
      {suffix && <Text style={[styles.affix, styles.suffix]}>{suffix}</Text>}
    </View>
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
  section: { fontSize: 16, fontWeight: '800', color: colors.text },
  row: { flexDirection: 'row', gap: 12 },
  hint: { fontSize: 12, color: colors.muted, lineHeight: 17 },
  affixField: { flex: 1 },
  // Lines up with the text inside Field's input (label above, 13px padding).
  affix: { position: 'absolute', bottom: 15, fontSize: 16, fontWeight: '700', color: colors.muted },
  prefix: { left: 14 },
  suffix: { right: 14 },
  withPrefix: { paddingLeft: 32 },
  withSuffix: { paddingRight: 52 },
  typeTile: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 14,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: colors.line,
    backgroundColor: colors.bg,
  },
  typeVeg: { borderColor: colors.brand, backgroundColor: colors.brandSoft },
  typeNonVeg: { borderColor: colors.danger, backgroundColor: colors.dangerSoft },
  typeText: { fontSize: 15, fontWeight: '800', color: colors.muted },
  vegMark: { width: 16, height: 16, borderWidth: 1.5, borderRadius: 3, alignItems: 'center', justifyContent: 'center' },
  vegDot: { width: 8, height: 8, borderRadius: 4 },
  missing: { fontSize: 13, color: colors.muted, textAlign: 'center' },
  readRow: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: radius.md, backgroundColor: colors.bg },
  readOk: { backgroundColor: colors.brandSoft },
  readFailed: { backgroundColor: colors.bg },
  readText: { flex: 1, fontSize: 13, lineHeight: 18, color: colors.text },
});
