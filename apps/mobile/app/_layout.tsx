import {
  AnimatedSplash,
  colors,
  configureVoiceAlerts,
  SheetProvider,
  themedHeaders,
  usePushNotifications,
  type PushData,
} from '@mealmate/ui';
import { useFonts } from 'expo-font';
import { Stack, router, type Href } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useSyncExternalStore } from 'react';
import 'react-native-reanimated';

import { CustomerService, getAuthToken, subscribeAuth } from '@/lib/api';

export {
  // Catch any errors thrown by the Layout component.
  ErrorBoundary,
} from 'expo-router';

export const unstable_settings = {
  // Ensure that reloading on `/modal` keeps a back button present.
  anchor: '(tabs)',
};

// Prevent the splash screen from auto-hiding before asset loading is complete.
SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [loaded, error] = useFonts({
    SpaceMono: require('../assets/fonts/SpaceMono-Regular.ttf'),
  });

  // Expo Router uses Error Boundaries to catch errors in the navigation tree.
  useEffect(() => {
    if (error) throw error;
  }, [error]);

  if (!loaded) {
    return null;
  }

  return (
    <>
      <RootLayoutNav />
      <AnimatedSplash
        icon={require('../assets/images/splash-icon.png')}
        background={colors.brandDark}
        tagline="Home-cooked tiffins from kitchens near you"
        onShown={() => SplashScreen.hideAsync()}
      />
    </>
  );
}

// A screen opened from a link or notification has nothing behind it, so close to the home tab.
const headers = themedHeaders(() => (router.canGoBack() ? router.back() : router.replace('/')));

// Spoken order updates: off until the customer turns them on in Profile. Names match assets/sounds.
configureVoiceAlerts({
  defaultOn: false,
  sounds: [
    { name: 'order_accepted', label: 'Order accepted (voice)' },
    { name: 'on_the_way', label: 'Food on the way (voice)' },
    { name: 'delivered', label: 'Delivered (voice)' },
  ],
});

/** A tapped notification opens its order or the support screen. */
function openNotification(data: PushData) {
  if (data.url?.startsWith('/order/') || data.url === '/support') router.push(data.url as Href);
  else if (data.url === '/subscriptions') router.navigate('/(tabs)/subscriptions');
}

function RootLayoutNav() {
  const token = useSyncExternalStore(subscribeAuth, getAuthToken);
  usePushNotifications({ signedIn: !!token, register: CustomerService.registerPush, onOpen: openNotification });

  return (
    <SheetProvider>
      <StatusBar style="dark" />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: colors.bg },
          headerShadowVisible: false,
          headerTintColor: colors.brand,
          headerTitleStyle: { color: colors.text, fontWeight: '800' },
          contentStyle: { backgroundColor: colors.bg },
          ...headers.back,
        }}>
        <Stack.Protected guard={!!token}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="cart" options={{ presentation: 'modal', title: 'Your order', ...headers.close }} />
          <Stack.Screen name="modal" options={{ presentation: 'modal', ...headers.close }} />
          <Stack.Screen name="food-safety" options={{ title: 'Food Safety & FSSAI' }} />
          <Stack.Screen name="support" options={{ title: 'Customer Support' }} />
          <Stack.Screen name="order/[id]" options={{ title: 'Order details' }} />
          <Stack.Screen
            name="cancellation-policy"
            options={{ title: 'Cancellation & Skip' }}
          />
        </Stack.Protected>
        <Stack.Protected guard={!token}>
          <Stack.Screen name="login" options={{ headerShown: false, animation: 'fade' }} />
          <Stack.Screen name="forgot-password" options={{ title: 'Reset password' }} />
        </Stack.Protected>
      </Stack>
    </SheetProvider>
  );
}
