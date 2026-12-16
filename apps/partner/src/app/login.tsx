import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { KeyboardAvoidingView, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  BrandHeader,
  Button,
  Card,
  CODE_LENGTH,
  colors,
  Field,
  FormScrollView,
  Notice,
  ResendLink,
  SignupCodeField,
  SwapView,
  useCountdown,
  useShake,
} from '@mealmate/ui';

import { useSession } from '@/lib/session';

type Mode = 'signIn' | 'signUp';

export default function LoginScreen() {
  const { signIn, signUp, requestSignupCode } = useSession();
  const [mode, setMode] = useState<Mode>('signIn');
  const [fullName, setFullName] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [shakeStyle, shake] = useShake();
  // Sign-up step 2: the code from the email. Null until it is sent.
  const [code, setCode] = useState<string | null>(null);
  const [resendIn, setResendIn] = useCountdown();

  const isSignUp = mode === 'signUp';
  const account = { fullName, businessName, email: email.trim(), phone, password };
  const verifying = isSignUp && code !== null;
  const ready = verifying
    ? code.length === CODE_LENGTH
    : isSignUp
      ? Boolean(fullName.trim() && businessName.trim() && email.trim() && phone && password.length >= 8)
      : Boolean(email.trim() && password);

  /** Emails the code, or signs up straight away when none is needed. True once signed up. */
  async function sendCode() {
    const sent = await requestSignupCode(account);
    if (!sent.codeSent) {
      await signUp(account);
      return true;
    }
    setCode('');
    setResendIn(sent.resendInSeconds);
    return false;
  }

  async function submit() {
    if (!ready || busy) return;
    setBusy(true);
    setError(undefined);
    try {
      if (!isSignUp) await signIn(account.email, password);
      else if (verifying) await signUp({ ...account, code });
      else if (!(await sendCode())) setBusy(false);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
      shake();
    }
  }

  async function resend() {
    setError(undefined);
    try {
      await sendCode();
    } catch (e) {
      setError((e as Error).message);
      shake();
    }
  }

  function switchMode() {
    setMode(isSignUp ? 'signIn' : 'signUp');
    setCode(null);
    setError(undefined);
  }

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />
      <SafeAreaView edges={['bottom']} style={styles.safe}>
        <KeyboardAvoidingView behavior="padding" style={styles.safe}>
          <FormScrollView contentContainerStyle={styles.container}>
            <BrandHeader
              suffix=" Partner"
              subtitle={
                isSignUp
                  ? 'Register your home kitchen. MealMate verifies it before customers can order.'
                  : 'Run your kitchen — live orders, menu and payouts.'
              }
            />
            <View style={styles.body}>
              <SwapView side={isSignUp ? 'right' : 'left'} style={styles.page}>
                <Card style={[styles.card, shakeStyle]}>
                  <Text style={styles.cardTitle}>
                    {verifying ? 'Verify your email' : isSignUp ? 'Create your account' : 'Welcome back'}
                  </Text>
                  {error && (
                    <Animated.View entering={FadeIn}>
                      <Notice text={error} tone="danger" />
                    </Animated.View>
                  )}
                  {verifying ? (
                    <SignupCodeField email={account.email} value={code} onChangeText={setCode} onSubmitEditing={submit} />
                  ) : (
                    <>
                      {isSignUp && (
                        <>
                          <Field placeholder="Your name" textContentType="name" value={fullName} onChangeText={setFullName} />
                          <Field
                            placeholder="Kitchen name"
                            textContentType="organizationName"
                            value={businessName}
                            onChangeText={setBusinessName}
                          />
                        </>
                      )}
                      <Field
                        placeholder="Kitchen email"
                        autoCapitalize="none"
                        autoComplete="email"
                        keyboardType="email-address"
                        textContentType="username"
                        value={email}
                        onChangeText={setEmail}
                      />
                      {isSignUp && (
                        <Field
                          placeholder="Mobile number"
                          keyboardType="phone-pad"
                          textContentType="telephoneNumber"
                          value={phone}
                          onChangeText={setPhone}
                        />
                      )}
                      <Field
                        placeholder={isSignUp ? 'Password (min 8 characters)' : 'Password'}
                        secureTextEntry
                        textContentType={isSignUp ? 'newPassword' : 'password'}
                        value={password}
                        onChangeText={setPassword}
                        onSubmitEditing={submit}
                      />
                    </>
                  )}
                  <Button
                    title={verifying ? 'Verify and create account' : isSignUp ? 'Create account' : 'Sign in'}
                    disabled={!ready}
                    loading={busy}
                    onPress={submit}
                  />
                  {verifying && (
                    <View style={styles.links}>
                      <Pressable
                        hitSlop={8}
                        onPress={() => {
                          setCode(null);
                          setError(undefined);
                        }}
                      >
                        <Text style={styles.link}>Change details</Text>
                      </Pressable>
                      <ResendLink label="Send a new code" seconds={resendIn} onPress={resend} />
                    </View>
                  )}
                  {!isSignUp && (
                    <Pressable
                      hitSlop={8}
                      onPress={() => router.push({ pathname: '/forgot-password', params: { email: email.trim() } })}
                    >
                      <Text style={[styles.switch, styles.switchLink]}>Forgot password?</Text>
                    </Pressable>
                  )}
                </Card>

                <Pressable onPress={switchMode} hitSlop={8}>
                  <Text style={styles.switch}>
                    {isSignUp ? 'Already registered? ' : 'New kitchen? '}
                    <Text style={styles.switchLink}>{isSignUp ? 'Sign in' : 'Create an account'}</Text>
                  </Text>
                </Pressable>
              </SwapView>
            </View>
          </FormScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  safe: { flex: 1 },
  container: { flexGrow: 1 },
  body: { marginTop: -36, paddingHorizontal: 20, paddingBottom: 20 },
  page: { gap: 18 },
  card: { gap: 12, padding: 20 },
  cardTitle: { fontSize: 20, fontWeight: '800', color: colors.text },
  switch: { textAlign: 'center', fontSize: 14, color: colors.muted },
  switchLink: { color: colors.brand, fontWeight: '800' },
  links: { flexDirection: 'row', justifyContent: 'space-between' },
  link: { fontSize: 14, fontWeight: '800', color: colors.brand },
});
