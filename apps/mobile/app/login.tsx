import { useState } from 'react';
import { KeyboardAvoidingView, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeInDown, FadeOutUp, ZoomIn } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Card, colors, Field, FormScrollView, layout, logo, Notice, radius, useShake } from '@mealmate/ui';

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
      <View style={styles.band} />
      <SafeAreaView style={styles.safe}>
        <KeyboardAvoidingView behavior="padding" style={styles.safe}>
          <FormScrollView contentContainerStyle={styles.container}>
            <View style={styles.brand}>
              <Animated.Image entering={ZoomIn.springify().dampingRatio(0.5)} source={logo} style={styles.logo} />
              <Animated.Text entering={FadeInDown.delay(120)} style={styles.title}>
                Meal<Text style={styles.titleAccent}>Mate</Text>
              </Animated.Text>
              <Animated.Text entering={FadeInDown.delay(200)} style={styles.subtitle}>
                Home-cooked tiffins from kitchens near you.
              </Animated.Text>
            </View>

            <Card entering={FadeInDown.delay(280).springify()} layout={layout} style={[styles.card, shakeStyle]}>
              <Text style={styles.cardTitle}>{isSignUp ? 'Create your account' : 'Welcome back'}</Text>
              {error && (
                <Animated.View entering={FadeIn}>
                  <Notice text={error} tone="danger" />
                </Animated.View>
              )}
              {isSignUp && (
                <Animated.View entering={FadeInDown} exiting={FadeOutUp}>
                  <Field placeholder="Your name" textContentType="name" value={fullName} onChangeText={setFullName} />
                </Animated.View>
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
                <Animated.View entering={FadeInDown} exiting={FadeOutUp}>
                  <Field
                    placeholder="Mobile number"
                    keyboardType="phone-pad"
                    textContentType="telephoneNumber"
                    value={phone}
                    onChangeText={setPhone}
                  />
                </Animated.View>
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
          </FormScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  band: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 320,
    backgroundColor: colors.brandDark,
    borderBottomLeftRadius: 36,
    borderBottomRightRadius: 36,
  },
  safe: { flex: 1 },
  container: { flexGrow: 1, justifyContent: 'center', padding: 20, gap: 18 },
  brand: { alignItems: 'center' },
  logo: { width: 88, height: 88, borderRadius: radius.lg + 4, marginBottom: 14 },
  title: { fontSize: 30, fontWeight: '800', color: colors.onDark },
  titleAccent: { color: colors.accentBright },
  subtitle: { fontSize: 15, color: colors.onDarkMuted, marginTop: 6, textAlign: 'center' },
  card: { gap: 12, padding: 20 },
  cardTitle: { fontSize: 20, fontWeight: '800', color: colors.text },
  switch: { textAlign: 'center', fontSize: 14, color: colors.muted },
  switchLink: { color: colors.brand, fontWeight: '800' },
});
