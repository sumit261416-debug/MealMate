import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View, type DimensionValue } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { HeaderButton, type IconName } from './components';
import { colors, radius } from './theme';

const TONES = {
  brand: { solid: colors.brand, soft: colors.brandSoft },
  accent: { solid: colors.accent, soft: colors.accentSoft },
  danger: { solid: colors.danger, soft: colors.dangerSoft },
};

type Props = {
  visible: boolean;
  /** The close button, a tap on the backdrop and Android back. */
  onClose: () => void;
  /** After the sheet has fully gone (iOS: when another modal may open). */
  onDismiss?: () => void;
  title: string;
  subtitle?: string;
  /** A badge left of the title. */
  icon?: IconName;
  tone?: keyof typeof TONES;
  /** Stays below the content, e.g. the main button. */
  footer?: ReactNode;
  /** Tallest the sheet may get; the content should scroll inside it. Default 92%. */
  maxHeight?: DimensionValue;
  children: ReactNode;
};

/**
 * The app's bottom sheet for forms and pickers, in the same style as its alerts: a white sheet with rounded
 * top corners and a handle, a badge, title and close button, sliding up over a dimmed green backdrop and back
 * down when it closes.
 */
export function BottomSheet({
  visible,
  onClose,
  onDismiss,
  title,
  subtitle,
  icon,
  tone = 'brand',
  footer,
  maxHeight = '92%',
  children,
}: Props) {
  const insets = useSafeAreaInsets();
  const { height: screenHeight } = useWindowDimensions();
  // Stays mounted while the closing slide plays.
  const [mounted, setMounted] = useState(visible);
  const progress = useSharedValue(0);
  const sheetHeight = useSharedValue(screenHeight);

  useEffect(() => {
    if (visible) {
      setMounted(true);
      progress.value = withTiming(1, { duration: 320, easing: Easing.out(Easing.cubic) });
    } else if (mounted) {
      progress.value = withTiming(0, { duration: 220, easing: Easing.in(Easing.quad) }, (finished) => {
        if (finished) scheduleOnRN(setMounted, false);
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a change of `visible` starts a slide
  }, [visible]);

  const backdropStyle = useAnimatedStyle(() => ({ opacity: progress.value }));
  const sheetStyle = useAnimatedStyle(() => ({ transform: [{ translateY: (1 - progress.value) * sheetHeight.value }] }));
  const colours = TONES[tone];

  return (
    <Modal
      visible={mounted}
      transparent
      animationType="none"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
      onDismiss={onDismiss}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.root}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close">
          <Animated.View style={[styles.backdrop, backdropStyle]} />
        </Pressable>
        <Animated.View
          onLayout={(e) => {
            sheetHeight.value = e.nativeEvent.layout.height;
          }}
          style={[styles.sheet, { maxHeight, paddingBottom: Math.max(insets.bottom, 12) + 8 }, sheetStyle]}>
          <View style={styles.handle} />
          <View style={styles.header}>
            {icon && (
              <View style={[styles.badge, { backgroundColor: colours.soft }]}>
                <Ionicons name={icon} size={20} color={colours.solid} />
              </View>
            )}
            <View style={styles.headerText}>
              <Text style={styles.title}>{title}</Text>
              {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
            </View>
            <HeaderButton icon="close" onPress={onClose} />
          </View>
          {/* Shrinks and scrolls when the sheet reaches its full height; header and footer keep their size. */}
          <View style={styles.body}>{children}</View>
          {footer ? <View style={styles.footer}>{footer}</View> : null}
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { flex: 1, backgroundColor: 'rgba(11, 30, 20, 0.5)' },
  sheet: {
    backgroundColor: colors.card,
    borderTopLeftRadius: radius.lg + 8,
    borderTopRightRadius: radius.lg + 8,
    paddingHorizontal: 20,
    paddingTop: 10,
  },
  handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: colors.line, marginBottom: 12 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  badge: { width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  headerText: { flex: 1, gap: 2 },
  title: { fontSize: 19, fontWeight: '800', color: colors.text },
  subtitle: { fontSize: 13, lineHeight: 18, color: colors.muted },
  body: { flexShrink: 1 },
  footer: { paddingTop: 12, gap: 8 },
});
