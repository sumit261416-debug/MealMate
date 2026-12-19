import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Linking, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, colors, enter, FormScrollView, type IconName, layout, radius, shadow, Tap, useSheet } from '@mealmate/ui';

import { CameraBlockedError, pickMenuPhoto, readMenuCard, type DishPhoto } from '@/lib/dish-photo';
import { useSession } from '@/lib/session';

type Row = {
  key: string;
  name: string;
  /** Rupees as typed. */
  price: string;
  isVeg: boolean;
  description: string | null;
  section: string | null;
  keep: boolean;
  alreadyOnMenu: boolean;
};

const TIPS: { icon: IconName; text: string }[] = [
  { icon: 'scan-outline', text: 'The whole card in the frame, held flat' },
  { icon: 'sunny-outline', text: 'Good light, no glare or shadow' },
  { icon: 'language-outline', text: 'Printed or handwritten, Hindi or English' },
];

const priceOk = (price: string) => {
  const rupees = Number(price);
  return price !== '' && Number.isFinite(rupees) && rupees >= 1 && rupees <= 2000;
};

/** Photograph the kitchen's menu card; every dish and price is read, checked by the partner, and added at once. */
export default function ScanMenuScreen() {
  const { request } = useSession();
  const alert = useSheet();
  const insets = useSafeAreaInsets();
  const [photo, setPhoto] = useState<DishPhoto>();
  const [reading, setReading] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [needsSettings, setNeedsSettings] = useState(false);
  const [rows, setRows] = useState<Row[]>();
  const [saving, setSaving] = useState(false);

  async function scan(source: 'camera' | 'library') {
    setProblem(undefined);
    setNeedsSettings(false);
    let picked: DishPhoto | null;
    try {
      picked = await pickMenuPhoto(source);
    } catch (e) {
      setProblem((e as Error).message);
      setNeedsSettings(e instanceof CameraBlockedError && e.needsSettings);
      return;
    }
    if (!picked) return;
    setPhoto(picked);
    setReading(true);
    try {
      const { dishes } = await readMenuCard(request, picked);
      setRows(
        dishes.map((dish, i) => ({
          key: `${i}-${dish.name}`,
          name: dish.name,
          price: dish.pricePaise ? String(dish.pricePaise / 100) : '',
          // Most home kitchens are veg; the partner can flip it.
          isVeg: dish.isVeg ?? true,
          description: dish.description,
          section: dish.section,
          keep: !dish.alreadyOnMenu,
          alreadyOnMenu: dish.alreadyOnMenu,
        })),
      );
    } catch (e) {
      setProblem((e as Error).message);
      setPhoto(undefined);
    } finally {
      setReading(false);
    }
  }

  const update = (key: string, change: Partial<Row>) =>
    setRows((current) => current?.map((row) => (row.key === key ? { ...row, ...change } : row)));

  const kept = rows?.filter((row) => row.keep) ?? [];
  const needPrice = kept.filter((row) => !priceOk(row.price) || row.name.trim().length < 2);
  const allOn = !!rows && rows.every((row) => row.keep || row.alreadyOnMenu);

  async function add() {
    if (needPrice.length > 0 || kept.length === 0) return;
    setSaving(true);
    try {
      const result = await request<{ added: number; skipped: number }>('/menu/items/bulk', {
        method: 'POST',
        body: JSON.stringify({
          items: kept.map((row) => ({
            name: row.name.trim(),
            pricePaise: Math.round(Number(row.price) * 100),
            isVeg: row.isVeg,
            description: row.description ?? undefined,
          })),
        }),
      });
      alert(
        `${result.added} dish${result.added === 1 ? '' : 'es'} added 🎉`,
        `Now add a photo to each dish: tap its photo square on your menu. Dishes with photos get more orders.${
          result.skipped ? ` ${result.skipped} already on your menu ${result.skipped === 1 ? 'was' : 'were'} skipped.` : ''
        }`,
        [{ text: 'Go to my menu', onPress: () => router.back() }],
        { icon: 'checkmark' },
      );
    } catch (e) {
      alert("Couldn't add the dishes", (e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  if (reading) return <Reading photo={photo} />;

  if (!rows) {
    return (
      <FormScrollView contentContainerStyle={styles.content}>
        <Animated.View entering={enter(0)} style={styles.hero}>
          <View style={styles.heroIcon}>
            <Ionicons name="document-text" size={34} color={colors.accentBright} />
          </View>
          <Text style={styles.heroTitle}>Your whole menu in one photo</Text>
          <Text style={styles.heroText}>
            Snap your menu card. We read every dish and its price, you check them, and they're on your menu in
            seconds. Add dish photos later, one by one.
          </Text>
        </Animated.View>

        <Animated.View entering={enter(1)} style={styles.tips}>
          {TIPS.map((tip) => (
            <View key={tip.text} style={styles.tip}>
              <Ionicons name={tip.icon} size={18} color={colors.brand} />
              <Text style={styles.tipText}>{tip.text}</Text>
            </View>
          ))}
        </Animated.View>

        {problem && (
          <Animated.View entering={FadeIn} style={styles.problem}>
            <Ionicons name="alert-circle-outline" size={18} color={colors.danger} />
            <View style={styles.flex}>
              <Text style={styles.problemText}>{problem}</Text>
              {needsSettings && (
                <Tap onPress={() => void Linking.openSettings()} style={styles.settings}>
                  <Text style={styles.settingsText}>Open settings</Text>
                </Tap>
              )}
            </View>
          </Animated.View>
        )}

        <Animated.View entering={enter(2)} style={styles.buttons}>
          <Button title="Take a photo" icon="camera" onPress={() => void scan('camera')} />
          <Button title="Choose from gallery" icon="images-outline" variant="secondary" onPress={() => void scan('library')} />
        </Animated.View>
      </FormScrollView>
    );
  }

  // Sections in the order the card lists them.
  const sections = [...new Set(rows.map((row) => row.section ?? ''))];

  return (
    <View style={styles.screen}>
      <FormScrollView contentContainerStyle={[styles.content, { paddingBottom: 140 }]}>
        <Animated.View entering={enter(0)} style={styles.found}>
          {photo && <Image source={{ uri: photo.uri }} style={styles.thumb} contentFit="cover" />}
          <View style={styles.flex}>
            <Text style={styles.foundTitle}>{rows.length} dishes found</Text>
            <Text style={styles.foundText}>Check names and prices. Untick anything you don't sell.</Text>
          </View>
        </Animated.View>

        <View style={styles.toolbar}>
          <Tap
            style={styles.selectAll}
            onPress={() => setRows((current) => current?.map((row) => ({ ...row, keep: row.alreadyOnMenu ? false : !allOn })))}
          >
            <Check on={allOn} />
            <Text style={styles.selectAllText}>{allOn ? 'Untick all' : 'Tick all'}</Text>
          </Tap>
          <Tap style={styles.rescan} onPress={() => setRows(undefined)}>
            <Ionicons name="camera-reverse-outline" size={16} color={colors.brand} />
            <Text style={styles.rescanText}>Scan again</Text>
          </Tap>
        </View>

        {sections.map((section) => (
          <View key={section || 'none'} style={styles.section}>
            {section ? <Text style={styles.sectionTitle}>{section}</Text> : null}
            {rows
              .filter((row) => (row.section ?? '') === section)
              .map((row, i) => (
                <DishRow key={row.key} row={row} index={i} onChange={(change) => update(row.key, change)} />
              ))}
          </View>
        ))}
      </FormScrollView>

      <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 12) + 4 }]}>
        <Text style={[styles.footerNote, needPrice.length > 0 && styles.footerWarn]}>
          {kept.length === 0
            ? 'Tick the dishes to add.'
            : needPrice.length > 0
              ? `Add a price (₹1–₹2000) to ${needPrice.length} ticked dish${needPrice.length === 1 ? '' : 'es'}.`
              : `${kept.length} dish${kept.length === 1 ? '' : 'es'} will be added to your menu.`}
        </Text>
        <Button
          title={kept.length ? `Add ${kept.length} dish${kept.length === 1 ? '' : 'es'}` : 'Add dishes'}
          icon="add-circle"
          onPress={add}
          loading={saving}
          disabled={kept.length === 0 || needPrice.length > 0}
        />
      </View>
    </View>
  );
}

function DishRow({ row, index, onChange }: { row: Row; index: number; onChange: (change: Partial<Row>) => void }) {
  const missingPrice = row.keep && !priceOk(row.price);
  return (
    <Animated.View entering={enter(index)} layout={layout} style={[styles.row, !row.keep && styles.rowOff]}>
      <Tap hitSlop={8} onPress={() => onChange({ keep: !row.keep })} style={styles.rowCheck}>
        <Check on={row.keep} />
      </Tap>
      <View style={styles.flex}>
        <TextInput
          value={row.name}
          onChangeText={(name) => onChange({ name })}
          style={styles.name}
          maxLength={100}
          editable={row.keep}
        />
        <View style={styles.rowMeta}>
          <Tap onPress={() => onChange({ isVeg: !row.isVeg })} style={[styles.veg, { borderColor: row.isVeg ? colors.brand : colors.danger }]}>
            <View style={[styles.vegDot, { backgroundColor: row.isVeg ? colors.brand : colors.danger }]} />
            <Text style={[styles.vegText, { color: row.isVeg ? colors.brand : colors.danger }]}>{row.isVeg ? 'Veg' : 'Non-veg'}</Text>
          </Tap>
          {row.alreadyOnMenu && <Text style={styles.already}>Already on menu</Text>}
          {row.description ? (
            <Text style={styles.desc} numberOfLines={1}>
              {row.description}
            </Text>
          ) : null}
        </View>
      </View>
      <View style={[styles.price, missingPrice && styles.priceMissing]}>
        <Text style={styles.rupee}>₹</Text>
        <TextInput
          value={row.price}
          onChangeText={(price) => onChange({ price: price.replace(/[^0-9.]/g, '') })}
          keyboardType="decimal-pad"
          placeholder="—"
          placeholderTextColor={colors.danger}
          style={styles.priceInput}
          maxLength={7}
          editable={row.keep}
        />
      </View>
    </Animated.View>
  );
}

function Check({ on }: { on: boolean }) {
  return (
    <View style={[styles.check, on && styles.checkOn]}>{on && <Ionicons name="checkmark" size={15} color={colors.onDark} />}</View>
  );
}

/** While the AI reads the card: the photo with a scan line sweeping over it. */
function Reading({ photo }: { photo?: DishPhoto }) {
  const sweep = useSharedValue(0);
  const [step, setStep] = useState(0);
  useEffect(() => {
    sweep.value = withRepeat(withTiming(1, { duration: 1400, easing: Easing.inOut(Easing.quad) }), -1, true);
    const timer = setInterval(() => setStep((s) => Math.min(s + 1, STEPS.length - 1)), 1800);
    return () => clearInterval(timer);
  }, [sweep]);
  const line = useAnimatedStyle(() => ({ top: `${sweep.value * 96}%` }));
  return (
    <View style={styles.reading}>
      <View style={styles.readingCard}>
        {photo && <Image source={{ uri: photo.uri }} style={styles.readingPhoto} contentFit="cover" />}
        <View style={styles.readingTint} />
        <Animated.View style={[styles.scanLine, line]} />
      </View>
      <Animated.Text key={step} entering={FadeIn} style={styles.readingTitle}>
        {STEPS[step]}
      </Animated.Text>
      <Text style={styles.readingText}>This takes a few seconds.</Text>
    </View>
  );
}

const STEPS = ['Reading your menu…', 'Finding dishes and prices…', 'Almost done…'];

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, gap: 14 },
  flex: { flex: 1 },
  hero: { backgroundColor: colors.brandDark, borderRadius: radius.lg, padding: 20, gap: 8, alignItems: 'center' },
  heroIcon: { width: 64, height: 64, borderRadius: 32, backgroundColor: 'rgba(255,255,255,0.1)', alignItems: 'center', justifyContent: 'center' },
  heroTitle: { color: colors.onDark, fontSize: 20, fontWeight: '900', textAlign: 'center' },
  heroText: { color: colors.onDarkMuted, fontSize: 13.5, lineHeight: 20, textAlign: 'center' },
  tips: { backgroundColor: colors.card, borderRadius: radius.lg, padding: 14, gap: 12, ...shadow },
  tip: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  tipText: { flex: 1, fontSize: 13.5, color: colors.text },
  problem: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.dangerSoft, borderRadius: radius.md, padding: 12 },
  problemText: { fontSize: 13, color: colors.danger, lineHeight: 18 },
  settings: { alignSelf: 'flex-start', marginTop: 8, paddingHorizontal: 12, paddingVertical: 6, borderRadius: radius.pill, backgroundColor: colors.danger },
  settingsText: { color: colors.onDark, fontSize: 12.5, fontWeight: '800' },
  buttons: { gap: 10 },
  found: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.brandSoft, borderRadius: radius.lg, padding: 12 },
  thumb: { width: 54, height: 72, borderRadius: 8, backgroundColor: colors.line },
  foundTitle: { fontSize: 17, fontWeight: '900', color: colors.brandDark },
  foundText: { fontSize: 12.5, color: colors.brandDark, marginTop: 2 },
  toolbar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  selectAll: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4 },
  selectAllText: { fontSize: 13.5, fontWeight: '700', color: colors.text },
  rescan: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingVertical: 4 },
  rescanText: { fontSize: 13.5, fontWeight: '800', color: colors.brand },
  section: { gap: 8 },
  sectionTitle: { fontSize: 12, fontWeight: '900', color: colors.accent, letterSpacing: 0.8, textTransform: 'uppercase', marginTop: 4 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.card,
    borderRadius: radius.md,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: colors.line,
  },
  rowOff: { opacity: 0.5 },
  rowCheck: { paddingVertical: 4 },
  check: { width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' },
  checkOn: { backgroundColor: colors.brand, borderColor: colors.brand },
  name: { fontSize: 15, fontWeight: '700', color: colors.text, paddingVertical: 2, paddingHorizontal: 0 },
  rowMeta: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 },
  veg: { flexDirection: 'row', alignItems: 'center', gap: 4, borderWidth: 1, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  vegDot: { width: 7, height: 7, borderRadius: 4 },
  vegText: { fontSize: 10.5, fontWeight: '800' },
  already: { fontSize: 10.5, fontWeight: '800', color: colors.accent, backgroundColor: colors.accentSoft, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, overflow: 'hidden' },
  desc: { flex: 1, fontSize: 11.5, color: colors.muted },
  price: {
    flexDirection: 'row',
    alignItems: 'center',
    minWidth: 76,
    borderRadius: radius.sm,
    borderWidth: 1.5,
    borderColor: colors.line,
    backgroundColor: colors.bg,
    paddingHorizontal: 8,
  },
  priceMissing: { borderColor: colors.danger, backgroundColor: colors.dangerSoft },
  rupee: { fontSize: 14, fontWeight: '800', color: colors.muted },
  priceInput: { flex: 1, fontSize: 15, fontWeight: '800', color: colors.text, paddingVertical: 8, paddingHorizontal: 4, textAlign: 'right' },
  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.card,
    paddingHorizontal: 16,
    paddingTop: 12,
    gap: 8,
    borderTopWidth: 1,
    borderTopColor: colors.line,
    ...shadow,
  },
  footerNote: { fontSize: 12.5, color: colors.muted, textAlign: 'center' },
  footerWarn: { color: colors.danger, fontWeight: '700' },
  reading: { flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 10 },
  readingCard: { width: 220, height: 300, borderRadius: radius.lg, overflow: 'hidden', backgroundColor: colors.card, marginBottom: 14, ...shadow },
  readingPhoto: { width: '100%', height: '100%' },
  readingTint: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: 'rgba(11,59,39,0.18)' },
  scanLine: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 4,
    backgroundColor: colors.accentBright,
    shadowColor: colors.accentBright,
    shadowOpacity: 0.9,
    shadowRadius: 10,
    elevation: 6,
  },
  readingTitle: { fontSize: 18, fontWeight: '900', color: colors.text },
  readingText: { fontSize: 13, color: colors.muted },
});

