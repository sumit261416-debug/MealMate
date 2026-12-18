import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { KeyboardAvoidingView, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  AuthTabs,
  BrandHeader,
  Button,
  Card,
  CODE_LENGTH,
  colors,
  Field,
  FormScrollView,
  isIndianMobile,
  MobileField,
  Notice,
  PRIVACY_URL,
  ResendLink,
  RiseIn,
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
      ? Boolean(fullName.trim() && businessName.trim() && email.trim() && isIndianMobile(phone) && password.length >= 8)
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

  // Each form starts empty: what was typed to sign in shouldn't show up in "Create account".
  function switchMode() {
    setMode(isSignUp ? 'signIn' : 'signUp');
    setFullName('');
    setBusinessName('');
    setEmail('');
    setPhone('');
    setPassword('');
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
              taglines={
                isSignUp
                  ? ['Register your home kitchen', 'MealMate verifies it before customers can order']
                  : [
                      'Run your kitchen from your phone',
                      'New orders the moment they come in',
                      'Update today’s menu in seconds',
                    ]
              }
              highlights={[
                { icon: 'notifications-outline', label: 'Live order alerts' },
                { icon: 'restaurant-outline', label: 'Easy menu' },
                { icon: 'wallet-outline', label: 'Payouts' },
              ]}
            />
            <RiseIn delay={420} style={styles.body}>
              <Card style={[styles.card, shakeStyle]}>
                {!verifying && (
                  <AuthTabs
                    options={['Sign in', 'Create account']}
                    selected={isSignUp ? 1 : 0}
                    onSelect={switchMode}
                  />
                )}
                <SwapView side={isSignUp ? 'right' : 'left'} style={styles.page}>
                  <View style={styles.heading}>
                    <Text style={styles.cardTitle}>
                      {verifying ? 'Verify your email' : isSignUp ? 'Create your account' : 'Welcome back'}
                    </Text>
                    {!verifying && (
                      <Text style={styles.cardSubtitle}>
                        {isSignUp
                          ? 'Tell us about you and your kitchen.'
                          : 'Sign in to manage today’s orders.'}
                      </Text>
                    )}
                  </View>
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
                          <Field
                            icon="person-outline"
                            placeholder="Your name"
                            textContentType="name"
                            autoComplete="name"
                            value={fullName}
                            onChangeText={setFullName}
                          />
                          <Field
                            icon="storefront-outline"
                            placeholder="Kitchen name"
                            textContentType="organizationName"
                            value={businessName}
                            onChangeText={setBusinessName}
                          />
                        </>
                      )}
                      <Field
                        icon="mail-outline"
                        placeholder="Kitchen email"
                        autoCapitalize="none"
                        autoComplete="email"
                        keyboardType="email-address"
                        textContentType="username"
                        value={email}
                        onChangeText={setEmail}
                      />
                      {isSignUp && <MobileField value={phone} onChangeText={setPhone} />}
                      <Field
                        icon="lock-closed-outline"
                        placeholder={isSignUp ? 'Password (min 8 characters)' : 'Password'}
                        secureTextEntry
                        textContentType={isSignUp ? 'newPassword' : 'password'}
                        value={password}
                        onChangeText={setPassword}
                        onSubmitEditing={submit}
                      />
                      {!isSignUp && (
                        <Pressable
                          hitSlop={8}
                          style={styles.forgot}
                          onPress={() => router.push({ pathname: '/forgot-password', params: { email: email.trim() } })}>
                          <Text style={styles.link}>Forgot password?</Text>
                        </Pressable>
                      )}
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
                        }}>
                        <Text style={styles.link}>Change details</Text>
                      </Pressable>
                      <ResendLink label="Resend OTP" seconds={resendIn} onPress={resend} />
                    </View>
                  )}
                </SwapView>
              </Card>
              <Text style={styles.legal}>
                By continuing you agree to MealMate’s{' '}
                <Text style={styles.legalLink} onPress={() => Linking.openURL(PRIVACY_URL)}>
                  Privacy Policy
                </Text>
              </Text>
            </RiseIn>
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
  body: { marginTop: -36, paddingHorizontal: 20, paddingBottom: 24, gap: 16 },
  card: { gap: 16, padding: 20 },
  page: { gap: 12 },
  heading: { gap: 4, marginBottom: 2 },
  cardTitle: { fontSize: 22, fontWeight: '900', color: colors.text },
  cardSubtitle: { fontSize: 14, lineHeight: 20, color: colors.muted },
  forgot: { alignSelf: 'flex-end', marginTop: -2 },
  links: { flexDirection: 'row', justifyContent: 'space-between' },
  link: { fontSize: 14, fontWeight: '800', color: colors.brand },
  legal: { textAlign: 'center', fontSize: 12.5, lineHeight: 18, color: colors.muted, paddingHorizontal: 12 },
  legalLink: { color: colors.brand, fontWeight: '700' },
});
