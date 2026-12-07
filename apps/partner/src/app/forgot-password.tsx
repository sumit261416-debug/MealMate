import { useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import { Button, Card, colors, enter, Field, FormScrollView, Notice } from '@mealmate/ui';

import { apiFetch } from '@/lib/api';
import { useSession } from '@/lib/session';

export default function ForgotPasswordScreen() {
  const params = useLocalSearchParams<{ email?: string }>();
  const { signIn } = useSession();
  const [step, setStep] = useState<'request' | 'reset'>('request');
  const [requested, setRequested] = useState(false);
  const [email, setEmail] = useState(params.email ?? '');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  const isReset = step === 'reset';
  const ready = Boolean(email.trim()) && (!isReset || (code.length === 8 && password.length >= 8));

  async function submit() {
    if (!ready || busy) return;
    setBusy(true);
    setError(undefined);
    try {
      if (isReset) {
        await apiFetch('/auth/partner/reset-password', {
          method: 'POST',
          body: JSON.stringify({ email: email.trim(), code, password }),
        });
        // Opens the kitchen; this screen goes away with the signed-out stack.
        await signIn(email.trim(), password);
        return;
      }
      await apiFetch('/auth/partner/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email: email.trim() }),
      });
      setRequested(true);
      setStep('reset');
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  }

  function switchStep() {
    setStep(isReset ? 'request' : 'reset');
    setRequested(false);
    setError(undefined);
  }

  return (
    <FormScrollView
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.content}
      automaticallyAdjustKeyboardInsets
    >
      <StatusBar style="dark" />
      <Text style={styles.intro}>
        {!isReset
          ? 'Enter your kitchen email. The MealMate team will call your registered mobile number with a reset code.'
          : requested
            ? 'Request sent. If this email has a kitchen account, we will call its registered mobile number with an 8-digit code.'
            : 'Enter the 8-digit code the MealMate team gave you and choose a new password.'}
      </Text>
      {error && <Notice text={error} tone="danger" />}
      <Card entering={enter(0)} style={styles.card}>
        <Field
          label="Kitchen email"
          autoCapitalize="none"
          autoComplete="email"
          keyboardType="email-address"
          textContentType="username"
          value={email}
          onChangeText={setEmail}
        />
        {isReset && (
          <>
            <Field
              label="Reset code"
              placeholder="8 digits"
              keyboardType="number-pad"
              textContentType="oneTimeCode"
              maxLength={8}
              value={code}
              onChangeText={setCode}
            />
            <Field
              label="New password"
              placeholder="Min 8 characters"
              secureTextEntry
              textContentType="newPassword"
              value={password}
              onChangeText={setPassword}
              onSubmitEditing={submit}
            />
          </>
        )}
        <Button
          title={isReset ? 'Change password' : 'Request reset code'}
          disabled={!ready}
          loading={busy}
          onPress={submit}
        />
      </Card>
      <Pressable onPress={switchStep} hitSlop={8}>
        <Text style={styles.link}>{isReset ? 'Ask for a new code' : 'I already have a code'}</Text>
      </Pressable>
    </FormScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 16 },
  intro: { fontSize: 15, lineHeight: 21, color: colors.muted },
  card: { gap: 12 },
  link: { textAlign: 'center', fontSize: 14, fontWeight: '800', color: colors.brand },
});
