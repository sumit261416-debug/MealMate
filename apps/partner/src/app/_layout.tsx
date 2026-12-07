import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { colors, SheetProvider } from '@mealmate/ui';

import { SessionProvider, useSession } from '@/lib/session';

export default function RootLayout() {
  return (
    <SessionProvider>
      <SheetProvider>
        <StatusBar style="dark" />
        <RootNavigator />
      </SheetProvider>
    </SessionProvider>
  );
}

function RootNavigator() {
  const { token } = useSession();

  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: colors.bg },
        headerShadowVisible: false,
        headerTintColor: colors.brand,
        headerTitleStyle: { color: colors.text, fontWeight: '800' },
        headerBackButtonDisplayMode: 'minimal',
        contentStyle: { backgroundColor: colors.bg },
      }}
    >
      <Stack.Protected guard={!!token}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="subscriptions" options={{ title: 'Subscriptions' }} />
        <Stack.Screen name="add-item" options={{ title: 'New dish', presentation: 'modal' }} />
      </Stack.Protected>
      <Stack.Protected guard={!token}>
        <Stack.Screen name="login" options={{ headerShown: false, animation: 'fade' }} />
        <Stack.Screen name="forgot-password" options={{ title: 'Reset password' }} />
      </Stack.Protected>
    </Stack>
  );
}
