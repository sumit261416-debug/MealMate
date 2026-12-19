import Ionicons from '@expo/vector-icons/Ionicons';
import { createContext, use, useCallback, useRef, useState, type PropsWithChildren, type ReactNode } from 'react';
import { Modal, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming, ZoomIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FullWindowOverlay } from 'react-native-screens';
import { scheduleOnRN } from 'react-native-worklets';

import { Button, type IconName } from './components';
import { colors, radius } from './theme';

type SheetButton = { text: string; style?: 'default' | 'cancel' | 'destructive'; onPress?: () => void };
type SheetOptions = {
  /** A round badge above the title, such as a tick when something worked. The heading is then centred. */
  icon?: IconName;
  tone?: 'success' | 'warning' | 'danger';
  /** Shown under the message, above the buttons. */
  content?: ReactNode;
};
type ShowSheet = (title: string, message?: string, buttons?: SheetButton[], options?: SheetOptions) => void;

const SheetContext = createContext<ShowSheet>(() => {});

/** Themed replacement for `Alert.alert` (same arguments, plus optional `SheetOptions`), shown as a bottom sheet. */
export const useSheet = () => use(SheetContext);

export function SheetProvider({ children }: PropsWithChildren) {
  const insets = useSafeAreaInsets();
  const { height: screenHeight } = useWindowDimensions();
  const [sheet, setSheet] = useState<{ title: string; message?: string; buttons: SheetButton[] } & SheetOptions>();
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
    (title, message, buttons = [{ text: 'OK' }], options) => {
      // Cancel always goes last, like an iOS action sheet.
      const ordered = [...buttons.filter((b) => b.style !== 'cancel'), ...buttons.filter((b) => b.style === 'cancel')];
      // Every sheet gets a badge so they all look alike: a warning for destructive choices, else an info mark.
      const destructive = ordered.some((b) => b.style === 'destructive');
      const badge: SheetOptions = destructive
        ? { icon: 'alert-circle-outline', tone: 'danger' }
        : { icon: 'information-circle-outline', tone: 'success' };
      setSheet({ title, message, buttons: ordered, ...(options?.icon ? {} : badge), ...options });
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
    runPending();
  }

  function runPending() {
    const action = pending.current;
    pending.current = undefined;
    action?.();
  }

  const cancel = sheet?.buttons.find((b) => b.style === 'cancel');
  const centred = sheet?.icon ? styles.centred : null;
  const tone = TONES[sheet?.tone ?? 'success'];

  return (
    <SheetContext value={show}>
      {children}
      <SheetLayer visible={!!sheet} onRequestClose={() => close(cancel)}>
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
            {sheet?.icon ? (
              <Animated.View
                entering={ZoomIn.delay(140).springify().damping(11)}
                style={[styles.badgeRing, { backgroundColor: tone.soft }]}
              >
                <View style={[styles.badge, { backgroundColor: tone.solid }]}>
                  <Ionicons name={sheet.icon} size={30} color={colors.onDark} />
                </View>
              </Animated.View>
            ) : null}
            <Text style={[styles.title, centred]}>{sheet?.title}</Text>
            {sheet?.message ? <Text style={[styles.message, centred]}>{sheet.message}</Text> : null}
            {sheet?.content}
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
      </SheetLayer>
    </SheetContext>
  );
}

/**
 * iOS: a window above everything. A React Native `Modal` can't open while a native modal screen (like the order
 * screen) is showing; it then stays invisible but covers the app, so every tap is swallowed.
 * Android: a `Modal`, which is its own dialog window and has no such problem.
 */
function SheetLayer({ visible, onRequestClose, children }: PropsWithChildren<{ visible: boolean; onRequestClose: () => void }>) {
  if (Platform.OS === 'ios') return visible ? <FullWindowOverlay>{children}</FullWindowOverlay> : null;
  return (
    <Modal visible={visible} transparent onRequestClose={onRequestClose}>
      {children}
    </Modal>
  );
}

const TONES = {
  success: { solid: colors.brand, soft: colors.brandSoft },
  warning: { solid: colors.accent, soft: colors.accentSoft },
  danger: { solid: colors.danger, soft: colors.dangerSoft },
};

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { flex: 1, backgroundColor: 'rgba(11, 30, 20, 0.5)' },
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
  centred: { textAlign: 'center' },
  badgeRing: {
    alignSelf: 'center',
    width: 80,
    height: 80,
    borderRadius: 40,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
    marginBottom: 6,
  },
  badge: { width: 58, height: 58, borderRadius: 29, alignItems: 'center', justifyContent: 'center' },
  actions: { gap: 8, marginTop: 10 },
});
