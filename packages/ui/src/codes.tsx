import { Pressable, StyleSheet, Text } from 'react-native';

import { Field } from './components';
import { colors } from './theme';

export const CODE_LENGTH = 6;

const digits = (text: string) => text.replace(/\D/g, '').slice(0, CODE_LENGTH);

/** A field for one 6-digit code. */
export function CodeField({
  label,
  value,
  onChangeText,
  onSubmitEditing,
}: {
  label: string;
  value: string;
  onChangeText: (code: string) => void;
  onSubmitEditing?: () => void;
}) {
  return (
    <Field
      label={label}
      placeholder="6 digits"
      keyboardType="number-pad"
      textContentType="oneTimeCode"
      autoComplete="one-time-code"
      maxLength={CODE_LENGTH}
      value={value}
      onChangeText={(text) => onChangeText(digits(text))}
      onSubmitEditing={onSubmitEditing}
    />
  );
}

/** The sign-up code field, saying where the code went. */
export function SignupCodeField({
  email,
  value,
  onChangeText,
  onSubmitEditing,
}: {
  email: string;
  value: string;
  onChangeText: (code: string) => void;
  onSubmitEditing?: () => void;
}) {
  return (
    <>
      <Text style={styles.hint}>
        We sent a {CODE_LENGTH}-digit code to {email}. Enter it to finish. Can't find it? Check Spam.
      </Text>
      <CodeField label="Code from email" value={value} onChangeText={onChangeText} onSubmitEditing={onSubmitEditing} />
    </>
  );
}

/** A link that asks for a new code, showing the wait until it can be pressed. */
export function ResendLink({
  label,
  seconds,
  disabled = false,
  onPress,
}: {
  label: string;
  seconds: number;
  disabled?: boolean;
  onPress: () => void;
}) {
  const waiting = seconds > 0;
  return (
    <Pressable onPress={onPress} disabled={waiting || disabled} hitSlop={8} accessibilityRole="button">
      <Text style={[styles.link, (waiting || disabled) && styles.waiting]}>
        {waiting ? `${label} in ${seconds}s` : label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  hint: { fontSize: 14, lineHeight: 20, color: colors.muted },
  link: { textAlign: 'center', fontSize: 14, fontWeight: '800', color: colors.brand },
  waiting: { color: colors.muted, fontWeight: '600' },
});
