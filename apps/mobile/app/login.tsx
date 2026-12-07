import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { KeyboardAvoidingView, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BrandHeader, Button, Card, colors, Field, FormScrollView, Notice, SwapView, useShake } from '@mealmate/ui';

import { signIn, signUp } from '@/lib/api';

export default function LoginScreen() {
  const [isSignUp, setIsSignUp] = useState(false);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [shakeStyle, shake] = useShake();

  const ready = isSignUp
    ? Boolean(fullName.trim() && email.trim() && phone && password.length >= 8)
    : Boolean(email.trim() && password);

  async function submit() {
    setBusy(true);
    setError(undefined);
    try {
      if (isSignUp) await signUp({ fullName, email: email.trim(), phone, password });
      else await signIn(email.trim(), password);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
      shake();
    }
  }

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />
      <SafeAreaView edges={['bottom']} style={styles.safe}>
        <KeyboardAvoidingView behavior="padding" style={styles.safe}>
          <FormScrollView contentContainerStyle={styles.container}>
            <BrandHeader subtitle="Home-cooked tiffins from kitchens near you." />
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
                    <Field placeholder="Your name" textContentType="name" value={fullName} onChangeText={setFullName} />
                  )}
                  <Field
                    placeholder="Email"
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
                  <Button title={isSignUp ? 'Create account' : 'Sign in'} disabled={!ready} loading={busy} onPress={submit} />
                </Card>

                <Pressable
                  hitSlop={8}
                  onPress={() => {
                    setIsSignUp(!isSignUp);
                    setError(undefined);
                  }}>
                  <Text style={styles.switch}>
                    {isSignUp ? 'Already have an account? ' : 'New to MealMate? '}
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
