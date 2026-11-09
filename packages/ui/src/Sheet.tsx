import { createContext, use, useCallback, useRef, useState, type PropsWithChildren } from 'react';
import { Modal, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { Button } from './components';
import { colors, radius } from './theme';

type SheetButton = { text: string; style?: 'default' | 'cancel' | 'destructive'; onPress?: () => void };
type ShowSheet = (title: string, message?: string, buttons?: SheetButton[]) => void;

const SheetContext = createContext<ShowSheet>(() => {});

/** Themed replacement for `Alert.alert` (same arguments), shown as a bottom sheet. */
export const useSheet = () => use(SheetContext);

export function SheetProvider({ children }: PropsWithChildren) {
  const insets = useSafeAreaInsets();
  const { height: screenHeight } = useWindowDimensions();
  const [sheet, setSheet] = useState<{ title: string; message?: string; buttons: SheetButton[] }>();
  // A tapped action runs after the sheet is gone, so it can open pickers or another sheet.
  const pending = useRef<() => void>(undefined);
  // 0 = below the screen, 1 = fully up. Until measured, a sheet starts a full screen below.
  const progress = useSharedValue(0);
  const sheetHeight = useSharedValue(screenHeight);

  const backdropStyle = useAnimatedStyle(() => ({ opacity: progress.value }));
  const sheetStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: (1 - progress.value) * sheetHeight.value }],
  }));

  const show = useCallback<ShowSheet>(
    (title, message, buttons = [{ text: 'OK' }]) => {
      // Cancel always goes last, like an iOS action sheet.
      const ordered = [...buttons.filter((b) => b.style !== 'cancel'), ...buttons.filter((b) => b.style === 'cancel')];
      setSheet({ title, message, buttons: ordered });
      progress.value = withTiming(1, { duration: 320, easing: Easing.out(Easing.cubic) });
    },
    [progress],
  );

  function close(button?: SheetButton) {
    pending.current = button?.onPress;
    progress.value = withTiming(0, { duration: 200, easing: Easing.in(Easing.quad) }, (finished) => {
      if (finished) scheduleOnRN(hide);
    });
  }

  function hide() {
    setSheet(undefined);
    sheetHeight.value = screenHeight;
    if (Platform.OS !== 'ios') runPending(); // `onDismiss` is iOS-only
  }

  function runPending() {
    const action = pending.current;
    pending.current = undefined;
    action?.();
  }

  const cancel = sheet?.buttons.find((b) => b.style === 'cancel');

  return (
    <SheetContext value={show}>
      {children}
      <Modal visible={!!sheet} transparent onRequestClose={() => close(cancel)} onDismiss={runPending}>
        <View style={styles.root}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => close(cancel)}>
            <Animated.View style={[styles.backdrop, backdropStyle]} />
          </Pressable>
          <Animated.View
            onLayout={(e) => {
              sheetHeight.value = e.nativeEvent.layout.height;
            }}
            style={[styles.sheet, { paddingBottom: insets.bottom + 16 }, sheetStyle]}
          >
            <View style={styles.handle} />
            <Text style={styles.title}>{sheet?.title}</Text>
            {sheet?.message ? <Text style={styles.message}>{sheet.message}</Text> : null}
            <View style={styles.actions}>
              {sheet?.buttons.map((button) => (
                <Button
                  key={button.text}
                  title={button.text}
                  variant={button.style === 'destructive' ? 'danger' : button.style === 'cancel' ? 'ghost' : 'primary'}
                  onPress={() => close(button)}
                />
              ))}
            </View>
          </Animated.View>
        </View>
      </Modal>
    </SheetContext>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { flex: 1, backgroundColor: 'rgba(11, 30, 20, 0.45)' },
  sheet: {
    backgroundColor: colors.card,
    borderTopLeftRadius: radius.lg + 8,
    borderTopRightRadius: radius.lg + 8,
    paddingHorizontal: 20,
    paddingTop: 10,
    gap: 8,
  },
  handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: colors.line, marginBottom: 8 },
  title: { fontSize: 20, fontWeight: '800', color: colors.text },
  message: { fontSize: 15, lineHeight: 21, color: colors.muted },
  actions: { gap: 8, marginTop: 10 },
});
