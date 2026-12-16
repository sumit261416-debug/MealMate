import { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Animated, { Easing, SlideInDown } from 'react-native-reanimated';
import { colors, FormScrollView, HeaderButton, radius, Tap, useSheet } from '@mealmate/ui';

import { CustomerAddress, CustomerService, devicePoint, Point, streetAddress } from '@/lib/api';

/** Form for a new PG / hostel address. It is pinned where the phone is and becomes the default. */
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
  // Where "Use my current address" found the phone; the address is pinned there.
  const [pinned, setPinned] = useState<Point | null>(null);
  const [locating, setLocating] = useState(false);

  async function fetchCurrentAddress() {
    setLocating(true);
    try {
      const point = await devicePoint();
      if (!point) {
        alert('Location needed', 'Turn on location access so we can find your current address.');
        return;
      }
      setPinned(point);
      const address = await streetAddress(point);
      if (address) setLine1(address);
      else alert('Address not found', 'We have your location, but not the street name. Please type it below.');
    } finally {
      setLocating(false);
    }
  }

  function close() {
    setPinned(null);
    onClose();
  }

  async function save() {
    if (!line1.trim() || !pgName.trim()) {
      alert('Required Fields', 'Please enter your PG / Hostel Name and Area address.');
      return;
    }

    setSaving(true);
    try {
      // The address is pinned where the customer is; kitchens are matched by distance from it.
      const point = pinned ?? (await devicePoint());
      if (!point) {
        alert('Location needed', 'Turn on location access so nearby kitchens can deliver to this address.');
        return;
      }
      const address = await CustomerService.createAddress({
        label: 'PG',
        pgName: pgName.trim(),
        roomFlat: roomFlat.trim() || undefined,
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
      onSaved(address);
      alert('Address Saved', 'Your PG room address has been saved for all future tiffin deliveries.');
    } catch (err) {
      alert('Error', err instanceof Error ? err.message : 'Failed to save address');
    } finally {
      setSaving(false);
    }
  }

  return (
    // The dimmed backdrop fades in while only the form slides up, so the backdrop doesn't sweep up the screen.
    <Modal visible={visible} animationType="fade" transparent onRequestClose={close}>
      <KeyboardAvoidingView behavior="padding" style={styles.overlay}>
        <Animated.View entering={SlideInDown.duration(300).easing(Easing.out(Easing.cubic))} style={styles.box}>
          <View style={styles.header}>
            <Text style={styles.title}>Add PG / Hostel Address</Text>
            <HeaderButton icon="close" onPress={close} />
          </View>

          <View style={styles.pinNote}>
            <Ionicons name="navigate" size={16} color={colors.brand} />
            <Text style={styles.pinNoteText}>
              We pin this address at your current location, so save it while you are at your PG.
            </Text>
          </View>

          <FormScrollView style={{ maxHeight: 420 }}>
            <Text style={styles.label}>Current Address</Text>
            <Tap
              style={[styles.locateButton, pinned && styles.locateButtonDone]}
              onPress={fetchCurrentAddress}
              disabled={locating}
              accessibilityLabel="Use my current address">
              {locating ? (
                <ActivityIndicator size="small" color={colors.brand} />
              ) : (
                <Ionicons name={pinned ? 'checkmark-circle' : 'locate'} size={20} color={colors.brand} />
              )}
              <View style={{ flex: 1 }}>
                <Text style={styles.locateTitle}>
                  {locating ? 'Finding your address…' : pinned ? 'Current address added' : 'Use my current address'}
                </Text>
                <Text style={styles.locateSub}>
                  {pinned ? 'Check the street address below · tap to fetch again' : 'Fills in the street address for you'}
                </Text>
              </View>
              {!locating && <Ionicons name={pinned ? 'refresh' : 'chevron-forward'} size={18} color={colors.muted} />}
            </Tap>

            <Text style={styles.label}>PG or Hostel Name *</Text>
            <TextInput
              style={styles.input}
              placeholder="e.g. Royal PG for Boys / Stanza Living"
              value={pgName}
              onChangeText={setPgName}
            />

            <Text style={styles.label}>Room / Flat Number *</Text>
            <TextInput
              style={styles.input}
              placeholder="e.g. Room 204 (2nd Floor)"
              value={roomFlat}
              onChangeText={setRoomFlat}
            />

            <Text style={styles.label}>Street / Building Address *</Text>
            <TextInput
              style={styles.input}
              placeholder="e.g. Plot B-14, Block C, Near Fortis"
              value={line1}
              onChangeText={setLine1}
            />

            <Text style={styles.label}>Nearby Landmark</Text>
            <TextInput
              style={styles.input}
              placeholder="e.g. Opposite Sector 62 Park"
              value={landmark}
              onChangeText={setLandmark}
            />

            <Text style={styles.label}>Instructions for Delivery Rider</Text>
            <TextInput
              style={styles.input}
              placeholder="e.g. Call upon reaching gate / leave at guard desk"
              value={instructions}
              onChangeText={setInstructions}
            />
          </FormScrollView>

          <Tap style={[styles.saveButton, saving && { opacity: 0.7 }]} onPress={save} disabled={saving}>
            {saving ? (
              <ActivityIndicator color={colors.onDark} size="small" />
            ) : (
              <Text style={styles.saveButtonText}>Save PG Address</Text>
            )}
          </Tap>
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(11, 30, 20, 0.45)', justifyContent: 'flex-end' },
  box: { backgroundColor: colors.card, borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 20, maxHeight: '85%' },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
    marginBottom: 12,
  },
  title: { fontSize: 20, fontWeight: '800', color: colors.text },
  pinNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.brandSoft,
    borderRadius: radius.md,
    padding: 10,
  },
  pinNoteText: { flex: 1, fontSize: 13, lineHeight: 18, color: colors.brandDark },
  locateButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.brand,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
    backgroundColor: colors.card,
  },
  locateButtonDone: { borderStyle: 'solid', backgroundColor: colors.brandSoft },
  locateTitle: { fontSize: 15, fontWeight: '700', color: colors.brandDark },
  locateSub: { fontSize: 12, color: colors.muted, marginTop: 2 },
  label: { fontSize: 13, fontWeight: '700', color: colors.muted, marginTop: 12, marginBottom: 6 },
  input: {
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    paddingVertical: 13,
    fontSize: 16,
    color: colors.text,
    backgroundColor: colors.bg,
  },
  saveButton: {
    backgroundColor: colors.brand,
    borderRadius: radius.md,
    minHeight: 50,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 18,
  },
  saveButtonText: { color: colors.onDark, fontSize: 16, fontWeight: '700' },
});
