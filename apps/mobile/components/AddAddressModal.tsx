import { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import Animated, { Easing, SlideInDown } from 'react-native-reanimated';
import { colors, Field, FormScrollView, HeaderButton, radius, Tap, useSheet } from '@mealmate/ui';

import { CustomerAddress, CustomerService, devicePoint, findOnMap, placeName, Point, streetAddress } from '@/lib/api';

/**
 * Form for a new PG / hostel address; it becomes the default. Kitchens are matched by distance from its
 * map pin, so the pin comes from what is typed: the phone's GPS is used only when "Use my current location"
 * filled in the street and it wasn't changed. A pin from typed text is shown for a check before saving.
 */
export function AddAddressModal({
  visible,
  onClose,
  onSaved,
}: {
  visible: boolean;
  onClose: () => void;
  onSaved: (address: CustomerAddress) => void;
}) {
  const alert = useSheet();
  const [pgName, setPgName] = useState('');
  const [roomFlat, setRoomFlat] = useState('');
  const [line1, setLine1] = useState('');
  const [landmark, setLandmark] = useState('');
  const [instructions, setInstructions] = useState('');
  const [saving, setSaving] = useState(false);
  // Where "Use my current location" found the phone, and the street it filled in. The pin is used only
  // while the street still reads the same: an edited street is looked up on the map instead.
  const [pinned, setPinned] = useState<Point | null>(null);
  const [gpsLine, setGpsLine] = useState<string | null>(null);
  // A pin found from the typed address, waiting for the customer to confirm the area it landed in.
  const [found, setFound] = useState<{ point: Point; area: string | null; query: string } | null>(null);
  // Shown in the form: alerts would open behind this modal.
  const [problem, setProblem] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  // Required fields show their message only after a first try to save.
  const [showErrors, setShowErrors] = useState(false);
  const insets = useSafeAreaInsets();

  async function fetchCurrentAddress() {
    setLocating(true);
    setProblem(null);
    setFound(null);
    try {
      const point = await devicePoint();
      if (!point) {
        setProblem('Turn on location access so we can find where you are, or type your address below.');
        return;
      }
      setPinned(point);
      const address = await streetAddress(point);
      if (address) {
        setLine1(address);
        setGpsLine(address);
      } else {
        setGpsLine(null);
        setProblem('We have your location, but not the street name. Please type it below.');
      }
    } finally {
      setLocating(false);
    }
  }

  // Text that places the address on the map: street first, then the landmark for a closer match.
  const mapQuery = [line1.trim(), landmark.trim()].filter(Boolean).join(', ');
  const usesGps = pinned !== null && (gpsLine === null || line1.trim() === gpsLine.trim());
  const confirming = found !== null && found.query === mapQuery;

  function close() {
    setPinned(null);
    setGpsLine(null);
    setFound(null);
    setProblem(null);
    setShowErrors(false);
    onClose();
  }

  async function save() {
    if (!pgName.trim() || !roomFlat.trim() || !line1.trim()) {
      setShowErrors(true);
      return;
    }

    setSaving(true);
    setProblem(null);
    try {
      let point: Point | null;
      if (usesGps) {
        point = pinned;
      } else if (confirming) {
        point = found.point;
      } else {
        // First tap: find the typed address on the map and show where it landed before saving.
        const match = await findOnMap(mapQuery);
        if (!match) {
          setProblem(
            'We couldn’t find this address on the map. Add the sector or area and city (e.g. “Sector 18, Noida”), or use your current location while at your PG.',
          );
          return;
        }
        setFound({ point: match, area: await placeName(match), query: mapQuery });
        return;
      }
      if (!point) return;
      const address = await CustomerService.createAddress({
        label: 'PG',
        pgName: pgName.trim(),
        roomFlat: roomFlat.trim(),
        line1: line1.trim(),
        landmark: landmark.trim() || undefined,
        instructions: instructions.trim() || undefined,
        ...point,
        isDefault: true,
      });

      setPgName('');
      setRoomFlat('');
      setLine1('');
      setLandmark('');
      setInstructions('');
      setPinned(null);
      setGpsLine(null);
      setFound(null);
      setShowErrors(false);
      onSaved(address);
      alert('Address Saved', 'Your PG room address has been saved for all future tiffin deliveries.');
    } catch (err) {
      setProblem(err instanceof Error ? err.message : 'Could not save the address. Please try again.');
    } finally {
      setSaving(false);
    }
  }

  const missing = {
    pgName: showErrors && !pgName.trim(),
    roomFlat: showErrors && !roomFlat.trim(),
    line1: showErrors && !line1.trim(),
  };

  return (
    // The dimmed backdrop fades in while only the form slides up, so the backdrop doesn't sweep up the screen.
    <Modal visible={visible} animationType="fade" transparent onRequestClose={close}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.overlay}>
        <Animated.View
          entering={SlideInDown.duration(300).easing(Easing.out(Easing.cubic))}
          style={[styles.box, { paddingBottom: Math.max(insets.bottom, 16) }]}>
          <View style={styles.header}>
            <View style={styles.headerText}>
              <Text style={styles.title}>Add PG / Hostel address</Text>
              <Text style={styles.subtitle}>Where should the kitchen deliver your tiffin?</Text>
            </View>
            <HeaderButton icon="close" onPress={close} />
          </View>

          <FormScrollView style={styles.scroll} contentContainerStyle={styles.form} automaticallyAdjustKeyboardInsets>
            <Tap
              style={[styles.locateButton, pinned && styles.locateButtonDone]}
              onPress={fetchCurrentAddress}
              disabled={locating}
              accessibilityLabel="Use my current address">
              <View style={styles.locateIcon}>
                {locating ? (
                  <ActivityIndicator size="small" color={colors.brand} />
                ) : (
                  <Ionicons name={pinned ? 'checkmark-circle' : 'locate'} size={20} color={colors.brand} />
                )}
              </View>
              <View style={styles.locateText}>
                <Text style={styles.locateTitle}>
                  {locating ? 'Finding your address…' : pinned ? 'Location pinned' : 'Use my current location'}
                </Text>
                <Text style={styles.locateSub}>
                  {pinned ? 'Check the street address below. Tap to fetch again.' : 'Fills in the street address for you'}
                </Text>
              </View>
              {!locating && <Ionicons name={pinned ? 'refresh' : 'chevron-forward'} size={18} color={colors.muted} />}
            </Tap>
            <View style={styles.pinNote}>
              <Ionicons name="information-circle-outline" size={16} color={colors.brandDark} />
              <Text style={styles.pinNoteText}>
                Not at your PG right now? Just type its full address below. We show kitchens within 1 km of it.
              </Text>
            </View>

            <Text style={styles.section}>Your room</Text>
            <Field
              label="PG or hostel name *"
              placeholder="e.g. Royal PG for Boys"
              value={pgName}
              onChangeText={setPgName}
              maxLength={80}
              style={missing.pgName && styles.inputError}
            />
            {missing.pgName && <Text style={styles.error}>Enter your PG or hostel name</Text>}
            <Field
              label="Room / flat number *"
              placeholder="e.g. Room 204, 2nd floor"
              value={roomFlat}
              onChangeText={setRoomFlat}
              maxLength={40}
              style={missing.roomFlat && styles.inputError}
            />
            {missing.roomFlat && <Text style={styles.error}>Enter your room or flat number</Text>}

            <Text style={styles.section}>Address</Text>
            <Field
              label="Street / building address *"
              placeholder="e.g. Plot B-14, Block C, Sector 62, Noida"
              value={line1}
              onChangeText={setLine1}
              multiline
              maxLength={200}
              style={[styles.twoLines, missing.line1 && styles.inputError]}
            />
            {missing.line1 && <Text style={styles.error}>Enter the street address, or use your current location</Text>}
            <Field
              label="Nearby landmark (optional)"
              placeholder="e.g. Opposite Sector 62 park"
              value={landmark}
              onChangeText={setLandmark}
              maxLength={100}
            />
            <Field
              label="Instructions for the rider (optional)"
              placeholder="e.g. Call at the gate, or leave it with the guard"
              value={instructions}
              onChangeText={setInstructions}
              multiline
              maxLength={200}
              style={styles.twoLines}
            />
          </FormScrollView>

          {problem && (
            <View style={[styles.notice, styles.noticeDanger]}>
              <Ionicons name="alert-circle" size={18} color={colors.danger} />
              <Text style={styles.noticeText}>{problem}</Text>
            </View>
          )}
          {confirming && !problem && (
            <View style={styles.notice}>
              <Ionicons name="location" size={18} color={colors.brand} />
              <Text style={styles.noticeText}>
                We placed this address in <Text style={styles.noticeStrong}>{found.area ?? 'the spot we found'}</Text>.
                Kitchens within 1 km of it will deliver here. Not right? Add the sector and city to the street.
              </Text>
            </View>
          )}

          <Tap style={[styles.saveButton, saving && styles.saving]} onPress={save} disabled={saving}>
            {saving ? (
              <ActivityIndicator color={colors.onDark} size="small" />
            ) : (
              <>
                <Ionicons name="checkmark-circle" size={20} color={colors.onDark} />
                <Text style={styles.saveButtonText}>{confirming ? 'Yes, save address' : 'Save address'}</Text>
              </>
            )}
          </Tap>
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(11, 30, 20, 0.45)', justifyContent: 'flex-end' },
  // Header and button keep their size; only the form between them shrinks and scrolls.
  box: {
    backgroundColor: colors.card,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingTop: 20,
    paddingHorizontal: 20,
    maxHeight: '92%',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  headerText: { flex: 1, gap: 2 },
  title: { fontSize: 20, fontWeight: '800', color: colors.text },
  subtitle: { fontSize: 13, color: colors.muted },
  scroll: { flexGrow: 0, flexShrink: 1 },
  form: { paddingTop: 14, paddingBottom: 8, gap: 10 },
  locateButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: colors.brand,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 12,
    backgroundColor: colors.card,
  },
  locateButtonDone: { borderStyle: 'solid', backgroundColor: colors.brandSoft },
  locateIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.brandSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  locateText: { flex: 1 },
  locateTitle: { fontSize: 15, fontWeight: '700', color: colors.brandDark },
  locateSub: { fontSize: 12, lineHeight: 16, color: colors.muted, marginTop: 2 },
  pinNote: { flexDirection: 'row', alignItems: 'flex-start', gap: 6, paddingHorizontal: 2 },
  pinNoteText: { flex: 1, fontSize: 12, lineHeight: 17, color: colors.muted },
  section: { fontSize: 15, fontWeight: '800', color: colors.text, marginTop: 8 },
  twoLines: { minHeight: 72 },
  inputError: { borderColor: colors.danger },
  error: { fontSize: 12, color: colors.danger, marginTop: -4 },
  saveButton: {
    flexDirection: 'row',
    gap: 8,
    backgroundColor: colors.brand,
    borderRadius: radius.md,
    minHeight: 52,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 12,
  },
  saving: { opacity: 0.7 },
  notice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    marginTop: 10,
    padding: 12,
    borderRadius: radius.md,
    backgroundColor: colors.brandSoft,
  },
  noticeDanger: { backgroundColor: colors.dangerSoft },
  noticeText: { flex: 1, fontSize: 13, lineHeight: 18, color: colors.text },
  noticeStrong: { fontWeight: '800' },
  saveButtonText: { color: colors.onDark, fontSize: 16, fontWeight: '800' },
});
