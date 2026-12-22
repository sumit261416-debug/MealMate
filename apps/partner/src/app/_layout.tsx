import { router, Stack, type Href } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import {
  AnimatedSplash,
  colors,
  configureVoiceAlerts,
  SheetProvider,
  themedHeaders,
  usePushNotifications,
  type PushData,
} from '@mealmate/ui';
import { Platform } from 'react-native';

import { apiFetch } from '@/lib/api';
import { SessionProvider, useSession } from '@/lib/session';

// The native splash stays up until the animated one below covers the screen.
SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  return (
    <SessionProvider>
      <SheetProvider>
        <StatusBar style="dark" />
        <RootNavigator />
        <AnimatedSplash
          icon={require('../../assets/splash-icon.png')}
          background="#e8850c"
          accent={colors.brandDark}
          suffix=" Partner"
          tagline="Your kitchen, your orders"
          onShown={() => SplashScreen.hideAsync()}
        />
      </SheetProvider>
    </SessionProvider>
  );
}

// A screen opened from a link or notification has nothing behind it, so close to the home tab.
const headers = themedHeaders(() => (router.canGoBack() ? router.back() : router.replace('/')));

// "Naya order aaya hai": on by default for kitchens, so a new order isn't missed. Names match assets/sounds.
configureVoiceAlerts({
  defaultOn: true,
  sounds: [
    { name: 'new_order', label: 'New orders (voice)' },
    { name: 'new_plan', label: 'New meal plans (voice)' },
    { name: 'order_cancelled', label: 'Cancelled orders (voice)' },
  ],
});

/** A tapped notification opens the orders list, the dashboard or the menu. */
function openNotification(data: PushData) {
  if (data.url === '/orders' || data.url === '/' || data.url === '/menu') router.navigate(data.url as Href);
  else if (data.url === '/subscriptions') router.push('/subscriptions');
}

function RootNavigator() {
  const { token } = useSession();
  usePushNotifications({
    signedIn: !!token,
    register: (pushToken, { voiceAlerts }) =>
      apiFetch(
        '/push/devices',
        { method: 'POST', body: JSON.stringify({ token: pushToken, app: 'partner', platform: Platform.OS, voiceAlerts }) },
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
        <Stack.Screen name="subscriptions" options={{ title: 'Meal plans' }} />
        <Stack.Screen name="plan-settings" options={{ title: 'Plan settings' }} />
        <Stack.Screen name="add-item" options={{ title: 'New dish', presentation: 'modal', ...headers.close }} />
        <Stack.Screen name="scan-menu" options={{ title: 'Scan menu card', presentation: 'modal', ...headers.close }} />
        <Stack.Screen name="offers" options={{ title: 'Offers & discounts' }} />
      </Stack.Protected>
      <Stack.Protected guard={!token}>
        <Stack.Screen name="login" options={{ headerShown: false, animation: 'fade' }} />
        <Stack.Screen name="forgot-password" options={{ title: 'Reset password' }} />
      </Stack.Protected>
    </Stack>
  );
}
