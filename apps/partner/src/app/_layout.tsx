import { router, Stack, type Href } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { colors, SheetProvider, themedHeaders, usePushNotifications, type PushData } from '@mealmate/ui';
import { Platform } from 'react-native';

import { apiFetch } from '@/lib/api';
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

const headers = themedHeaders(() => router.back());

/** A tapped notification opens the orders list, the dashboard or the menu. */
function openNotification(data: PushData) {
  if (data.url === '/orders' || data.url === '/' || data.url === '/menu') router.navigate(data.url as Href);
}

function RootNavigator() {
  const { token } = useSession();
  usePushNotifications({
    signedIn: !!token,
    register: (pushToken) =>
      apiFetch(
        '/push/devices',
        { method: 'POST', body: JSON.stringify({ token: pushToken, app: 'partner', platform: Platform.OS }) },
        token,
      ),
    onOpen: openNotification,
  });

  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: colors.bg },
        headerShadowVisible: false,
        headerTintColor: colors.brand,
        headerTitleStyle: { color: colors.text, fontWeight: '800' },
        contentStyle: { backgroundColor: colors.bg },
        ...headers.back,
      }}
    >
      <Stack.Protected guard={!!token}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="subscriptions" options={{ title: 'Subscriptions' }} />
        <Stack.Screen name="add-item" options={{ title: 'New dish', presentation: 'modal', ...headers.close }} />
      </Stack.Protected>
      <Stack.Protected guard={!token}>
        <Stack.Screen name="login" options={{ headerShown: false, animation: 'fade' }} />
        <Stack.Screen name="forgot-password" options={{ title: 'Reset password' }} />
      </Stack.Protected>
    </Stack>
  );
}
