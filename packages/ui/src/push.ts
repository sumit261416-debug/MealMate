import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking, Platform } from 'react-native';

import { colors } from './theme';

/**
 * Push notifications for both apps. The API sends them through Expo's push service; this file gets the
 * phone's Expo push token, hands it to the app to register, and opens the right screen when one is tapped.
 *
 * Push only works in installed builds (development or store builds): Expo Go has no push since SDK 53, and
 * the web has none. A build also needs an EAS project ID (`eas init`) and the APNs / FCM keys in EAS.
 */

/** What the API puts on every notification. `url` is the screen to open when it is tapped. */
export type PushData = { type?: string; orderId?: string; ticketId?: string; url?: string };

/** The Android channel the API sends to; created before asking for permission. */
export const PUSH_CHANNEL_ID = 'orders';

export const pushSupported =
  Platform.OS !== 'web' && Constants.executionEnvironment !== ExecutionEnvironment.StoreClient;

if (Platform.OS !== 'web') {
  // While the app is open, notifications still show as a banner, with sound.
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

async function ensureChannel() {
  if (Platform.OS !== 'android') return;
  // Android 13+ only shows the permission prompt once a channel exists.
  await Notifications.setNotificationChannelAsync(PUSH_CHANNEL_ID, {
    name: 'Orders and updates',
    importance: Notifications.AndroidImportance.HIGH,
    vibrationPattern: [0, 250, 150, 250],
    lightColor: colors.brand,
    sound: 'default',
  });
}

export type PushPermission = 'granted' | 'denied' | 'undetermined' | 'unsupported';

export async function getPushPermission(): Promise<PushPermission> {
  if (!pushSupported) return 'unsupported';
  const permission = await Notifications.getPermissionsAsync();
  if (permission.granted) return 'granted';
  return permission.canAskAgain ? 'undetermined' : 'denied';
}

/**
 * Asks for permission if it may (`ask`), then returns this phone's Expo push token.
 * null: push can't work here, the person said no, or the build has no EAS project ID.
 */
export async function getPushToken({ ask }: { ask: boolean }): Promise<string | null> {
  if (!pushSupported) return null;
  await ensureChannel();
  let permission = await Notifications.getPermissionsAsync();
  if (!permission.granted && permission.canAskAgain && ask) {
    permission = await Notifications.requestPermissionsAsync();
  }
  if (!permission.granted) return null;

  const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
  if (!projectId) {
    console.warn('Push notifications need an EAS project ID: run `eas init` in this app, then rebuild it.');
    return null;
  }
  const { data } = await Notifications.getExpoPushTokenAsync({ projectId });
  return data;
}

/** How the signed-in app sends a token to the API, and the token it registered (to unregister it on sign-out). */
let registerToken: ((token: string) => Promise<unknown>) | null = null;
let registeredToken: string | null = null;
let knownPermission: PushPermission | null = null;
const permissionListeners = new Set<(permission: PushPermission) => void>();

// One sync at a time: getting the Expo token fetches the device token, which fires the token listener again.
let syncing: Promise<void> | null = null;
// The last device token the listener saw. Only a real change starts a new sync; otherwise a failing sync
// (no network) would fire the listener, which syncs again, in an endless loop.
let lastDeviceToken: string | null = null;

function syncPush(ask: boolean): Promise<void> {
  // A sync that may ask for permission still runs after a quiet one already under way.
  if (ask && syncing) return syncing.then(() => syncPush(true));
  syncing ??= runSync(ask).finally(() => {
    syncing = null;
  });
  return syncing;
}

async function runSync(ask: boolean) {
  // Signing out meanwhile must not register this phone for the old account.
  const register = registerToken;
  try {
    const token = await getPushToken({ ask });
    knownPermission = await getPushPermission();
    permissionListeners.forEach((listener) => listener(knownPermission!));
    if (!token || !register || registerToken !== register || token === registeredToken) return;
    await register(token);
    registeredToken = token;
  } catch (error) {
    console.warn('Could not turn on push notifications', error);
  }
}

/** Call while the session still works, just before signing out: this phone stops getting that account's notifications. */
export function unregisterPush(send: (token: string) => Promise<unknown>) {
  const token = registeredToken;
  registeredToken = null;
  if (token) void send(token).catch(() => undefined);
}

function dataOf(notification: Notifications.Notification): PushData {
  return (notification.request.content.data ?? {}) as PushData;
}

/**
 * For the root layout. While someone is signed in, registers this phone (asking for permission the first
 * time, and again on every launch since tokens can change), and calls `onOpen` for a tapped notification,
 * including the one that launched the app.
 */
export function usePushNotifications({
  signedIn,
  register,
  onOpen,
}: {
  signedIn: boolean;
  /** Sends the token to the API (POST /v1/push/devices). */
  register: (token: string) => Promise<unknown>;
  onOpen: (data: PushData) => void;
}) {
  const openRef = useRef(onOpen);
  openRef.current = onOpen;
  registerToken = signedIn ? register : null;
  if (!signedIn) registeredToken = null;

  useEffect(() => {
    if (!signedIn || !pushSupported) return;
    void syncPush(true);
    // Back from the phone's Settings, where notifications may have been turned on or off.
    const appState = AppState.addEventListener('change', async (state) => {
      if (state !== 'active') return;
      const permission = await getPushPermission();
      if (permission !== knownPermission || (permission === 'granted' && !registeredToken)) void syncPush(false);
    });
    const tokens = Notifications.addPushTokenListener((token) => {
      const key = JSON.stringify(token.data);
      if (key === lastDeviceToken) return;
      lastDeviceToken = key;
      void syncPush(false);
    });
    return () => {
      appState.remove();
      tokens.remove();
    };
  }, [signedIn]);

  useEffect(() => {
    if (!signedIn || !pushSupported) return;
    const open = (response: Notifications.NotificationResponse | null) => {
      if (!response) return;
      Notifications.clearLastNotificationResponse();
      openRef.current(dataOf(response.notification));
    };
    // The notification that launched the app, if any.
    open(Notifications.getLastNotificationResponse());
    const taps = Notifications.addNotificationResponseReceivedListener(open);
    return () => taps.remove();
  }, [signedIn]);
}

/** For a settings row: whether notifications are on, and `enable` to ask again or open the phone's Settings. */
export function usePushPermission() {
  const [permission, setPermission] = useState<PushPermission>(pushSupported ? 'undetermined' : 'unsupported');

  useEffect(() => {
    if (!pushSupported) return;
    void getPushPermission().then(setPermission);
    permissionListeners.add(setPermission);
    return () => {
      permissionListeners.delete(setPermission);
    };
  }, []);

  const enable = useCallback(async () => {
    if ((await getPushPermission()) === 'denied') {
      await Linking.openSettings();
      return;
    }
    await syncPush(true);
  }, []);

  return { permission, enable };
}

/** Runs `listener` for each notification that arrives while the app is open, e.g. to refresh what is on screen. */
export function usePushReceived(listener: (data: PushData) => void) {
  const listenerRef = useRef(listener);
  listenerRef.current = listener;
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const received = Notifications.addNotificationReceivedListener((notification) =>
      listenerRef.current(dataOf(notification)),
    );
    return () => received.remove();
  }, []);
}
