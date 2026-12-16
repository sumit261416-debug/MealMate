import { useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import {
  Button,
  Card,
  CODE_LENGTH,
  CodeField,
  colors,
  enter,
  Field,
  FormScrollView,
  Notice,
  ResendLink,
  useCountdown,
} from '@mealmate/ui';

import { apiFetch } from '@/lib/api';
import { useSession, type CodeTimes } from '@/lib/session';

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
  const [resendIn, setResendIn] = useCountdown();

  const isReset = step === 'reset';
  const ready = Boolean(email.trim()) && (!isReset || (code.length === CODE_LENGTH && password.length >= 8));

  async function sendCode() {
    const sent = await apiFetch<CodeTimes>('/auth/partner/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email: email.trim() }),
    });
    setRequested(true);
    setCode('');
    setResendIn(sent.resendInSeconds);
    setStep('reset');
  }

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
      await sendCode();
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  }

  async function resend() {
    setError(undefined);
    try {
      await sendCode();
    } catch (e) {
      setError((e as Error).message);
    }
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
          ? `Enter your kitchen email. We'll email you a ${CODE_LENGTH}-digit code.`
          : requested
            ? `If this email has a kitchen account, we emailed it a ${CODE_LENGTH}-digit code. It works for 10 minutes. Can't find it? Check Spam.`
            : 'Enter the code from the email, or the one the MealMate team gave you, and choose a new password.'}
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
            <CodeField label="Code" value={code} onChangeText={setCode} />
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
        <Button title={isReset ? 'Change password' : 'Send code'} disabled={!ready} loading={busy} onPress={submit} />
      </Card>
      {isReset ? (
        <ResendLink label="Send a new code" seconds={resendIn} disabled={!email.trim()} onPress={resend} />
      ) : (
        <Pressable onPress={() => setStep('reset')} hitSlop={8}>
          <Text style={styles.link}>I already have a code</Text>
        </Pressable>
      )}
    </FormScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 16 },
  intro: { fontSize: 15, lineHeight: 21, color: colors.muted },
  card: { gap: 12 },
  link: { textAlign: 'center', fontSize: 14, fontWeight: '800', color: colors.brand },
});
