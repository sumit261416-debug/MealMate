import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { KeyboardAvoidingView, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BrandHeader, Button, Card, colors, Field, FormScrollView, Notice, SwapView, useShake } from '@mealmate/ui';

import { useSession } from '@/lib/session';

type Mode = 'signIn' | 'signUp';

export default function LoginScreen() {
  const { signIn, signUp } = useSession();
  const [mode, setMode] = useState<Mode>('signIn');
  const [fullName, setFullName] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [shakeStyle, shake] = useShake();

  const isSignUp = mode === 'signUp';
  const ready = isSignUp
    ? Boolean(fullName.trim() && businessName.trim() && email.trim() && phone && password.length >= 8)
    : Boolean(email.trim() && password);

  async function submit() {
    setBusy(true);
    setError(undefined);
    try {
      if (isSignUp) {
        await signUp({ fullName, businessName, email: email.trim(), phone, password });
      } else {
        await signIn(email.trim(), password);
      }
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
      shake();
    }
  }

  function switchMode() {
    setMode(isSignUp ? 'signIn' : 'signUp');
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
                  <Text style={styles.cardTitle}>{isSignUp ? 'Create your account' : 'Welcome back'}</Text>
                  {error && (
                    <Animated.View entering={FadeIn}>
                      <Notice text={error} tone="danger" />
                    </Animated.View>
                  )}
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
                  <Button
                    title={isSignUp ? 'Create account' : 'Sign in'}
                    disabled={!ready}
                    loading={busy}
                    onPress={submit}
                  />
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
});
