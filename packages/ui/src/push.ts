import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Notifications from 'expo-notifications';
import * as SecureStore from 'expo-secure-store';
import * as Speech from 'expo-speech';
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
export type PushData = { type?: string; orderId?: string; ticketId?: string; url?: string; speak?: string };

/** The Android channel the API sends to; created before asking for permission. */
export const PUSH_CHANNEL_ID = 'orders';

export const pushSupported =
  Platform.OS !== 'web' && Constants.executionEnvironment !== ExecutionEnvironment.StoreClient;

// ---------- Voice alerts ----------
//
// Important notifications can be spoken. When the app is closed the phone plays a recorded line that
// ships in the app (assets/sounds/<name>.wav, on its own Android channel `voice_<name>`); while it is open
// the app reads the full message aloud (`speak` in the data). The API only does either for phones that
// registered with voice alerts on.

/** A recorded alert bundled in the app; `label` is the channel name shown in Android's notification settings. */
export type VoiceAlertSound = { name: string; label: string };

let voiceConfig: { sounds: VoiceAlertSound[]; defaultOn: boolean } | null = null;
let voiceOn: boolean | null = null;
const voiceListeners = new Set<(on: boolean) => void>();
const VOICE_KEY = 'mealmate.voice-alerts';

/** Called once by each app, at startup, with the sounds it ships and whether voice is on until changed. */
export function configureVoiceAlerts(config: { sounds: VoiceAlertSound[]; defaultOn: boolean }) {
  voiceConfig = config;
}

function voiceEnabled(): boolean {
  if (!voiceConfig || Platform.OS === 'web') return false;
  if (voiceOn === null) {
    const saved = SecureStore.getItem(VOICE_KEY);
    voiceOn = saved === null ? voiceConfig.defaultOn : saved === '1';
  }
  return voiceOn;
}

function say(text: string) {
  Speech.speak(text, { language: 'hi-IN', rate: 0.95 });
}

if (Platform.OS !== 'web') {
  // While the app is open, notifications still show as a banner, with sound, or read aloud with voice alerts on.
  Notifications.setNotificationHandler({
    handleNotification: async (notification) => {
      const speak = voiceEnabled() ? dataOf(notification).speak : undefined;
      if (speak) say(speak);
      return {
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: !speak,
        shouldSetBadge: false,
      };
    },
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
  for (const sound of voiceConfig?.sounds ?? []) {
    await Notifications.setNotificationChannelAsync(`voice_${sound.name}`, {
      name: sound.label,
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 250, 150, 250],
      lightColor: colors.brand,
      sound: `${sound.name}.wav`,
    });
  }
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
export type RegisterPush = (token: string, options: { voiceAlerts: boolean }) => Promise<unknown>;
let registerToken: RegisterPush | null = null;
let registeredToken: string | null = null;
let registeredVoice: boolean | null = null;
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
    const voiceAlerts = voiceEnabled();
    if (!token || !register || registerToken !== register) return;
    if (token === registeredToken && voiceAlerts === registeredVoice) return;
    await register(token, { voiceAlerts });
    registeredToken = token;
    registeredVoice = voiceAlerts;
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
  /** Sends the token to the API (POST /v1/push/devices), with whether this phone wants voice alerts. */
  register: RegisterPush;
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

/**
 * For a settings switch: whether important notifications are spoken on this phone. Turning it on says a
 * short sample, so people hear what it sounds like, and tells the API (it picks the sound per phone).
 */
export function useVoiceAlerts() {
  const [enabled, setState] = useState(voiceEnabled);

  useEffect(() => {
    voiceListeners.add(setState);
    return () => {
      voiceListeners.delete(setState);
    };
  }, []);

  const setEnabled = useCallback(async (on: boolean) => {
    voiceOn = on;
    voiceListeners.forEach((listener) => listener(on));
    await SecureStore.setItemAsync(VOICE_KEY, on ? '1' : '0').catch(() => undefined);
    if (on) say('वॉइस अलर्ट चालू हो गए हैं। ज़रूरी नोटिफिकेशन अब बोलकर बताए जाएंगे।');
    else Speech.stop();
    // A sync already under way may have sent the old choice: send again after it.
    await (syncing ?? Promise.resolve()).then(() => syncPush(false));
  }, []);

  return { supported: pushSupported && !!voiceConfig, enabled, setEnabled };
}
