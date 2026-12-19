import { useRef } from 'react';
import { Platform, ScrollView, StyleSheet } from 'react-native';
import { ActionList, BottomSheet, colors } from '@mealmate/ui';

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
    <BottomSheet
      visible={visible}
      onClose={onClose}
      onDismiss={runPending}
      icon="location"
      title="Show kitchens near"
      subtitle={`We list home kitchens within ${radiusLabel} of the place you pick.`}>
      <ScrollView style={styles.scroll} contentContainerStyle={styles.list} showsVerticalScrollIndicator={false}>
        <ActionList
          style={styles.actions}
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
      </ScrollView>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 0 },
  list: { paddingTop: 14 },
  // A soft panel on the white sheet, so the rows read as one group.
  actions: { backgroundColor: colors.bg, borderWidth: 1, borderColor: colors.line, shadowOpacity: 0, elevation: 0 },
});
