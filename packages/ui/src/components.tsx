import Ionicons from '@expo/vector-icons/Ionicons';
import { createContext, use, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import type { ComponentProps, ComponentRef, Ref } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
  type ScrollViewProps,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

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

type Action = {
  icon: IconName;
  title: string;
  subtitle?: string;
  danger?: boolean;
  onPress?: () => void;
  /** Shows a switch instead of the arrow; tapping the row flips it. */
  toggle?: { value: boolean; onChange: (value: boolean) => void };
};

/** A card of settings-style rows; `danger` marks destructive ones like deleting the account. */
export function ActionList({ actions, style, ...props }: ComponentProps<typeof Card> & { actions: Action[] }) {
  return (
    <Card {...props} style={[styles.actionList, style]}>
      {actions.map(({ icon, title, subtitle, danger, onPress, toggle }) => (
        <Pressable
          key={title}
          onPress={toggle ? () => toggle.onChange(!toggle.value) : onPress}
          accessibilityRole={toggle ? 'switch' : 'button'}
          accessibilityState={toggle ? { checked: toggle.value } : undefined}
          style={({ pressed }) => [styles.actionRow, pressed && styles.actionRowPressed]}
        >
          <View style={[styles.actionIcon, danger && styles.actionIconDanger]}>
            <Ionicons name={icon} size={18} color={danger ? colors.danger : colors.brand} />
          </View>
          <View style={styles.actionBody}>
            <Text style={[styles.actionTitle, danger && styles.actionTitleDanger]}>{title}</Text>
            {subtitle && <Text style={styles.actionSubtitle}>{subtitle}</Text>}
          </View>
          {toggle ? (
            <Switch
              value={toggle.value}
              onValueChange={toggle.onChange}
              trackColor={{ true: colors.brand, false: colors.line }}
              thumbColor={colors.card}
            />
          ) : (
            <Ionicons name="chevron-forward" size={18} color={colors.muted} />
          )}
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
 * uses headerLeft / headerRight. `back` is for pushed screens, `close` for modals (iOS: X on the right, swipe down
 * works too; Android: the back button, as modals there are full screens).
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
    // Android shows modals as full screens with the system back arrow, so they get the same back button
    // as pushed screens; an X as well would be two ways to do one thing.
    close:
      Platform.OS === 'ios'
        ? {
            headerLeft: () => null,
            unstable_headerLeftItems: () => [],
            headerRight: () => <HeaderButton icon="close" onPress={goBack} />,
            unstable_headerRightItems: () => [item('close')],
          }
        : {
            headerLeft: () => <HeaderButton icon="back" onPress={goBack} />,
            headerBackVisible: false,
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
type Reveal = (input: ComponentRef<typeof TextInput> | null) => void;
/** Lets a Field inside a FormScrollView scroll itself above the keyboard when focused. */
const RevealField = createContext<Reveal | null>(null);
const GAP_ABOVE_KEYBOARD = 24;

/**
 * A scrolling form. Tapping outside a field closes the keyboard. On Android the app is drawn
 * edge to edge, so the keyboard and the navigation bar cover the screen instead of shrinking
 * it: this view adds room for them and scrolls the focused field into sight. (iOS screens
 * pass `automaticallyAdjustKeyboardInsets`.)
 */
export function FormScrollView({
  children,
  contentContainerStyle,
  ref,
  onLayout,
  onScroll,
  ...props
}: ScrollViewProps & { ref?: Ref<ComponentRef<typeof ScrollView>> }) {
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  useImperativeHandle(ref, () => scroll.current!, []);
  const { bottom: navBar } = useSafeAreaInsets();
  const offset = useRef(0);
  const frame = useRef({ top: 0, height: 0 });
  const covered = useRef(0);
  // How much of this view the keyboard covers.
  const [keyboardCover, setKeyboardCover] = useState(0);

  const reveal = useCallback<Reveal>((input) => {
    const view = scroll.current;
    const content = view?.getInnerViewRef();
    if (!input || !view || !content) return;
    input.measureLayout(content, (_x, y, _w, h) => {
      const visible = frame.current.height - covered.current;
      if (y + h + GAP_ABOVE_KEYBOARD > offset.current + visible) {
        view.scrollTo({ y: y + h + GAP_ABOVE_KEYBOARD - visible, animated: true });
      } else if (y - GAP_ABOVE_KEYBOARD < offset.current) {
        view.scrollTo({ y: Math.max(0, y - GAP_ABOVE_KEYBOARD), animated: true });
      }
    });
  }, []);

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const shown = Keyboard.addListener('keyboardDidShow', (e) => {
      scroll.current?.measureInWindow((_x, top, _w, height) => {
        frame.current = { top, height };
        covered.current = Math.max(0, top + height - e.endCoordinates.screenY);
        setKeyboardCover(covered.current);
        // Wait a frame for the added room before scrolling into it.
        requestAnimationFrame(() => reveal(TextInput.State.currentlyFocusedInput() as ComponentRef<typeof TextInput>));
      });
    });
    const hidden = Keyboard.addListener('keyboardDidHide', () => {
      covered.current = 0;
      setKeyboardCover(0);
    });
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, [reveal]);

  // The last field and button stay above the navigation bar too.
  const room = Platform.OS === 'android' ? Math.max(keyboardCover, navBar) : 0;
  return (
    <RevealField value={Platform.OS === 'android' ? reveal : null}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        {...props}
        ref={scroll}
        scrollEventThrottle={16}
        onScroll={(e) => {
          offset.current = e.nativeEvent.contentOffset.y;
          onScroll?.(e);
        }}
        onLayout={(e) => {
          onLayout?.(e);
          scroll.current?.measureInWindow((_x, top, _w, height) => {
            frame.current = { top, height };
          });
        }}
        contentContainerStyle={[styles.grow, room ? { paddingBottom: room } : null]}
      >
        <Pressable accessible={false} onPress={Keyboard.dismiss} style={[styles.grow, contentContainerStyle]}>
          {children}
        </Pressable>
      </ScrollView>
    </RevealField>
  );
}

/**
 * A text field. `icon` adds a leading icon; a `secureTextEntry` field gets a show/hide button.
 * The border turns brand green while it has focus.
 */
export function Field({
  label,
  icon,
  style,
  onFocus,
  onBlur,
  secureTextEntry,
  ...input
}: TextInputProps & { label?: string; icon?: IconName }) {
  const reveal = use(RevealField);
  const ref = useRef<ComponentRef<typeof TextInput>>(null);
  const [focused, setFocused] = useState(false);
  const [shown, setShown] = useState(false);
  const handlers = {
    onFocus: (e: Parameters<NonNullable<TextInputProps['onFocus']>>[0]) => {
      setFocused(true);
      onFocus?.(e);
      // When the keyboard is already open, moving to another field doesn't fire keyboardDidShow.
      if (reveal) setTimeout(() => reveal(ref.current), 50);
    },
    onBlur: (e: Parameters<NonNullable<TextInputProps['onBlur']>>[0]) => {
      setFocused(false);
      onBlur?.(e);
    },
  };
  const boxed = icon || secureTextEntry;
  return (
    <View style={styles.field}>
      {label && <Text style={styles.label}>{label}</Text>}
      {boxed ? (
        <View style={[styles.input, styles.inputRow, focused && styles.inputFocused]}>
          {icon && <Ionicons name={icon} size={19} color={focused ? colors.brand : colors.muted} />}
          <TextInput
            ref={ref}
            placeholderTextColor={colors.muted}
            {...input}
            {...handlers}
            secureTextEntry={secureTextEntry && !shown}
            style={[styles.inputInner, style]}
          />
          {secureTextEntry && (
            <Pressable
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel={shown ? 'Hide password' : 'Show password'}
              onPress={() => setShown(!shown)}>
              <Ionicons name={shown ? 'eye-off-outline' : 'eye-outline'} size={20} color={colors.muted} />
            </Pressable>
          )}
        </View>
      ) : (
        <TextInput
          ref={ref}
          placeholderTextColor={colors.muted}
          {...input}
          {...handlers}
          style={[styles.input, input.multiline && styles.multiline, focused && styles.inputFocused, style]}
        />
      )}
    </View>
  );
}

/** An Indian mobile number: 10 digits, starting 6–9. */
export const isIndianMobile = (digits: string) => /^[6-9]\d{9}$/.test(digits);

/** Keeps only the 10-digit number, so a pasted "+91 98765-43210" or "098765 43210" still fits. */
function toMobileDigits(text: string) {
  const digits = text.replace(/\D/g, '');
  if (digits.length > 10 && /^(91|0)/.test(digits)) return digits.slice(-10);
  return digits.slice(0, 10);
}

/** An Indian mobile number field: a fixed +91, digits only, never more than 10. `value` is the 10 digits. */
export function MobileField({
  value,
  onChangeText,
  onBlur,
  ...input
}: Omit<TextInputProps, 'value' | 'onChangeText' | 'keyboardType' | 'maxLength'> & {
  value: string;
  onChangeText: (digits: string) => void;
}) {
  const [touched, setTouched] = useState(false);
  const [focused, setFocused] = useState(false);
  const reveal = use(RevealField);
  const ref = useRef<ComponentRef<typeof TextInput>>(null);
  const problem =
    value.length === 10 && !isIndianMobile(value)
      ? 'Mobile numbers start with 6, 7, 8 or 9'
      : touched && value.length > 0 && value.length < 10
        ? `Enter all 10 digits (${10 - value.length} more)`
        : undefined;
  return (
    <View style={styles.field}>
      <View style={[styles.input, styles.mobileRow, focused && styles.inputFocused, problem && styles.inputError]}>
        <Text style={styles.mobilePrefix}>+91</Text>
        <View style={styles.mobileDivider} />
        <TextInput
          ref={ref}
          placeholderTextColor={colors.muted}
          placeholder="10-digit mobile number"
          keyboardType="number-pad"
          textContentType="telephoneNumber"
          autoComplete="tel"
          {...input}
          value={value}
          // A paste or autofill can bring +91 and spaces, so the length is limited here, not by maxLength.
          onChangeText={(text) => onChangeText(toMobileDigits(text))}
          onFocus={(e) => {
            setFocused(true);
            input.onFocus?.(e);
            if (reveal) setTimeout(() => reveal(ref.current), 50);
          }}
          onBlur={(e) => {
            setFocused(false);
            setTouched(true);
            onBlur?.(e);
          }}
          style={styles.mobileInput}
        />
      </View>
      {problem && <Text style={styles.fieldError}>{problem}</Text>}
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
  inputError: { borderColor: colors.danger },
  inputFocused: { borderColor: colors.brand },
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 0 },
  inputInner: { flex: 1, paddingVertical: 13, fontSize: 16, color: colors.text },
  fieldError: { fontSize: 12.5, fontWeight: '600', color: colors.danger },
  mobileRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 0 },
  mobilePrefix: { fontSize: 16, fontWeight: '700', color: colors.text },
  mobileDivider: { width: 1, alignSelf: 'stretch', marginVertical: 12, marginHorizontal: 12, backgroundColor: colors.line },
  mobileInput: { flex: 1, paddingVertical: 13, fontSize: 16, color: colors.text },
});
