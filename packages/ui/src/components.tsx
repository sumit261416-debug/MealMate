import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps, ComponentRef, Ref } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type ScrollViewProps,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';
import Animated from 'react-native-reanimated';

import { Tap } from './motion';
import { colors, radius, shadow } from './theme';

export type IconName = ComponentProps<typeof Ionicons>['name'];

/** Full-screen placeholder while a resource loads, or its error if loading failed. */
export function Loading({ error }: { error?: string }) {
  return (
    <View style={styles.center}>
      {error ? <Notice text={error} tone="danger" /> : <ActivityIndicator color={colors.brand} />}
    </View>
  );
}

export function Notice({ text, tone = 'muted' }: { text: string; tone?: 'muted' | 'danger' | 'warn' }) {
  return <Text style={[styles.notice, styles[tone]]}>{text}</Text>;
}

/** Accepts Reanimated's `entering` / `exiting` / `layout` animations. */
export function Card({ style, ...props }: ComponentProps<typeof Animated.View>) {
  return <Animated.View {...props} style={[styles.card, style]} />;
}

type Action = { icon: IconName; title: string; subtitle?: string; danger?: boolean; onPress?: () => void };

/** A card of settings-style rows; `danger` marks destructive ones like deleting the account. */
export function ActionList({ actions, style, ...props }: ComponentProps<typeof Card> & { actions: Action[] }) {
  return (
    <Card {...props} style={[styles.actionList, style]}>
      {actions.map(({ icon, title, subtitle, danger, onPress }) => (
        <Pressable
          key={title}
          onPress={onPress}
          style={({ pressed }) => [styles.actionRow, pressed && styles.actionRowPressed]}
        >
          <View style={[styles.actionIcon, danger && styles.actionIconDanger]}>
            <Ionicons name={icon} size={18} color={danger ? colors.danger : colors.brand} />
          </View>
          <View style={styles.actionBody}>
            <Text style={[styles.actionTitle, danger && styles.actionTitleDanger]}>{title}</Text>
            {subtitle && <Text style={styles.actionSubtitle}>{subtitle}</Text>}
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.muted} />
        </Pressable>
      ))}
    </Card>
  );
}

/**
 * Round back / close button for screen headers, in the app's colours. iOS 26 wraps header buttons in its own
 * glass capsule; show it with `hidesSharedBackground` (see the apps' root layouts) so only this circle is drawn.
 */
export function HeaderButton({ icon = 'back', onPress }: { icon?: 'back' | 'close'; onPress: () => void }) {
  return (
    <Tap
      onPress={onPress}
      hitSlop={10}
      accessibilityRole="button"
      accessibilityLabel={icon === 'close' ? 'Close' : 'Go back'}
      style={styles.headerButton}
    >
      <Ionicons
        name={icon === 'close' ? 'close' : 'chevron-back'}
        size={icon === 'close' ? 20 : 22}
        color={colors.brandDark}
        style={icon === 'back' ? styles.headerBackIcon : undefined}
      />
    </Tap>
  );
}

/**
 * Stack header options that put HeaderButton where the system back button would be. On iOS 26 the buttons go in
 * as header items with `hidesSharedBackground`, otherwise the system draws its glass capsule around them; Android
 * uses headerLeft / headerRight. `back` is for pushed screens, `close` for modals (X on the right, swipe down works too).
 */
export function themedHeaders(goBack: () => void) {
  const item = (icon: 'back' | 'close') => ({
    type: 'custom' as const,
    element: <HeaderButton icon={icon} onPress={goBack} />,
    hidesSharedBackground: true,
  });
  return {
    back: {
      headerLeft: ({ canGoBack }: { canGoBack?: boolean }) =>
        canGoBack ? <HeaderButton icon="back" onPress={goBack} /> : null,
      unstable_headerLeftItems: ({ canGoBack }: { canGoBack?: boolean }) => (canGoBack ? [item('back')] : []),
    },
    close: {
      headerLeft: () => null,
      unstable_headerLeftItems: () => [],
      headerRight: () => <HeaderButton icon="close" onPress={goBack} />,
      unstable_headerRightItems: () => [item('close')],
    },
  };
}

export function Chip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <Tap onPress={onPress} style={[styles.chip, active && styles.chipActive]}>
      <Text style={[styles.chipText, active && styles.chipTextActive]}>{label}</Text>
    </Tap>
  );
}

const BUTTON_VARIANTS = {
  primary: { backgroundColor: colors.brand, color: colors.onDark },
  secondary: { backgroundColor: colors.brandSoft, color: colors.brand },
  danger: { backgroundColor: colors.dangerSoft, color: colors.danger },
  ghost: { backgroundColor: 'transparent', color: colors.muted },
};

export function Button({
  title,
  onPress,
  variant = 'primary',
  icon,
  loading,
  disabled,
  style,
}: {
  title: string;
  onPress: () => void;
  variant?: keyof typeof BUTTON_VARIANTS;
  icon?: IconName;
  loading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const { backgroundColor, color } = BUTTON_VARIANTS[variant];
  return (
    <Tap
      onPress={onPress}
      disabled={disabled || loading}
      style={[styles.button, { backgroundColor }, disabled && styles.buttonDisabled, style]}
    >
      {loading ? (
        <ActivityIndicator color={color} />
      ) : (
        <>
          {icon && <Ionicons name={icon} size={18} color={color} />}
          <Text style={[styles.buttonText, { color }]}>{title}</Text>
        </>
      )}
    </Tap>
  );
}

/**
 * ScrollView for screens with fields: tapping outside a field blurs it. ScrollView only does this while
 * a software keyboard is up, so with a hardware keyboard (simulator, iPad) the caret would otherwise stay.
 * The tap catcher sits inside the scroll content: an ancestor that becomes the touch responder stops iOS scrolling.
 */
export function FormScrollView({
  children,
  contentContainerStyle,
  ...props
}: ScrollViewProps & { ref?: Ref<ComponentRef<typeof ScrollView>> }) {
  return (
    <ScrollView keyboardShouldPersistTaps="handled" {...props} contentContainerStyle={styles.grow}>
      <Pressable accessible={false} onPress={Keyboard.dismiss} style={[styles.grow, contentContainerStyle]}>
        {children}
      </Pressable>
    </ScrollView>
  );
}

export function Field({ label, style, ...input }: TextInputProps & { label?: string }) {
  return (
    <View style={styles.field}>
      {label && <Text style={styles.label}>{label}</Text>}
      <TextInput
        placeholderTextColor={colors.muted}
        {...input}
        style={[styles.input, input.multiline && styles.multiline, style]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  headerButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.brandSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // The chevron's visual centre sits right of its box.
  headerBackIcon: { marginLeft: -2 },
  grow: { flexGrow: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: colors.bg },
  notice: { padding: 14, borderRadius: radius.md, fontSize: 14, lineHeight: 20, overflow: 'hidden' },
  muted: { color: colors.muted, backgroundColor: colors.card, textAlign: 'center' },
  danger: { color: colors.danger, backgroundColor: colors.dangerSoft },
  warn: { color: colors.accent, backgroundColor: colors.accentSoft },
  card: { backgroundColor: colors.card, borderRadius: radius.lg, padding: 16, gap: 10, ...shadow },
  actionList: { padding: 6, gap: 2 },
  actionRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10, borderRadius: radius.md },
  actionRowPressed: { backgroundColor: colors.bg },
  actionIcon: {
    width: 36,
    height: 36,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.brandSoft,
  },
  actionIconDanger: { backgroundColor: colors.dangerSoft },
  actionBody: { flex: 1, gap: 2 },
  actionTitle: { fontSize: 15, fontWeight: '700', color: colors.text },
  actionTitleDanger: { color: colors.danger },
  actionSubtitle: { fontSize: 12, color: colors.muted },
  chip: {
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: radius.pill,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line,
  },
  chipActive: { backgroundColor: colors.brandDark, borderColor: colors.brandDark },
  chipText: { fontSize: 13, fontWeight: '700', color: colors.text },
  chipTextActive: { color: colors.onDark },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 50,
    paddingHorizontal: 18,
    borderRadius: radius.md,
  },
  buttonDisabled: { opacity: 0.45 },
  buttonText: { fontSize: 16, fontWeight: '700' },
  field: { gap: 6 },
  label: { fontSize: 13, fontWeight: '700', color: colors.muted },
  input: {
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    paddingVertical: 13,
    fontSize: 16,
    color: colors.text,
  },
  multiline: { minHeight: 90, textAlignVertical: 'top' },
});
