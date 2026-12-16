import { useRef } from 'react';
import { Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ActionList, colors, radius } from '@mealmate/ui';

import { CustomerAddress } from '@/lib/api';

/** Chosen in the picker to list kitchens around the phone instead of a saved address. */
export const CURRENT_LOCATION = 'current';

/** Bottom sheet for where to look for kitchens: the phone's location or a saved address. Closes before it acts. */
export function LocationPicker({
  visible,
  addresses,
  selected,
  radiusLabel,
  onChoose,
  onAddAddress,
  onClose,
}: {
  visible: boolean;
  addresses: CustomerAddress[];
  /** An address id or CURRENT_LOCATION. */
  selected?: string;
  radiusLabel: string;
  onChoose: (choice: string) => void;
  onAddAddress: () => void;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  // iOS can't open another modal (the address form) until this one is gone, so act on dismiss there.
  const pending = useRef<() => void>(undefined);
  function pick(action: () => void) {
    onClose();
    if (Platform.OS === 'ios') pending.current = action;
    else action();
  }
  function runPending() {
    const action = pending.current;
    pending.current = undefined;
    action?.();
  }

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} onDismiss={runPending}>
      <View style={styles.root}>
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close" />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]}>
          <View style={styles.handle} />
          <Text style={styles.title}>Show kitchens near</Text>
          <Text style={styles.message}>We list home kitchens within {radiusLabel} of the place you pick.</Text>
          <ActionList
            actions={[
              {
                icon: selected === CURRENT_LOCATION ? 'checkmark-circle' : 'navigate',
                title: 'Use my current location',
                subtitle: 'Finds where you are now with GPS',
                onPress: () => pick(() => onChoose(CURRENT_LOCATION)),
              },
              ...addresses.map((address) => ({
                icon: selected === address.id ? ('checkmark-circle' as const) : ('home-outline' as const),
                title: address.pgName || address.line1,
                subtitle: address.pgName ? address.line1 : undefined,
                onPress: () => pick(() => onChoose(address.id)),
              })),
              { icon: 'add-circle-outline', title: 'Add a delivery address', onPress: () => pick(onAddAddress) },
            ]}
          />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(11, 30, 20, 0.45)' },
  sheet: {
    backgroundColor: colors.bg,
    borderTopLeftRadius: radius.lg + 8,
    borderTopRightRadius: radius.lg + 8,
    paddingHorizontal: 16,
    paddingTop: 10,
    gap: 10,
  },
  handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: colors.line },
  title: { fontSize: 20, fontWeight: '800', color: colors.text, paddingHorizontal: 4 },
  message: { fontSize: 14, lineHeight: 20, color: colors.muted, paddingHorizontal: 4, marginBottom: 4 },
});
