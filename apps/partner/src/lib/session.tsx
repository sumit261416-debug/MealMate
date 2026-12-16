import * as SecureStore from 'expo-secure-store';
import { unregisterPush } from '@mealmate/ui';
import { createContext, use, useCallback, useMemo, useRef, useState, type PropsWithChildren } from 'react';

import { ApiError, apiFetch } from './api';

const TOKEN_KEY = 'partner_token';

type LoginResponse = { accessToken: string; user: { roles: string[] } };

export type SignUpInput = {
  fullName: string;
  businessName: string;
  email: string;
  phone: string;
  password: string;
};

/** How long an emailed code works, and the wait before asking for another. */
export type CodeTimes = { expiresInMinutes: number; resendInSeconds: number };

type Session = {
  token: string | null;
  signIn: (email: string, password: string) => Promise<void>;
  /** Checks the details and emails a code. `codeSent: false`: sign up without one. */
  requestSignupCode: (input: SignUpInput) => Promise<CodeTimes & { codeSent: boolean }>;
  signUp: (input: SignUpInput & { code?: string }) => Promise<void>;
  signOut: () => void;
  request: <T>(path: string, init?: RequestInit) => Promise<T>;
};

const SessionContext = createContext<Session | null>(null);

export function SessionProvider({ children }: PropsWithChildren) {
  const [token, setToken] = useState(() => SecureStore.getItem(TOKEN_KEY));
  const tokenRef = useRef(token);
  tokenRef.current = token;

  const signOut = useCallback(() => {
    // Sent while the session still works: this phone stops getting the kitchen's notifications.
    const session = tokenRef.current;
    unregisterPush((pushToken) =>
      apiFetch('/push/devices', { method: 'DELETE', body: JSON.stringify({ token: pushToken }) }, session),
    );
    void SecureStore.deleteItemAsync(TOKEN_KEY);
    setToken(null);
  }, []);

  const session = useMemo<Session>(() => {
    async function start(path: string, body: object) {
      const data = await apiFetch<LoginResponse>(path, { method: 'POST', body: JSON.stringify(body) });
      if (!data.user.roles.includes('kitchen_partner')) {
        throw new Error('This app is for kitchen partners only.');
      }
      await SecureStore.setItemAsync(TOKEN_KEY, data.accessToken);
      setToken(data.accessToken);
    }

    return {
      token,
      signOut,
      signIn: (email, password) => start('/auth/login', { email, password }),
      requestSignupCode: (input) =>
        apiFetch<CodeTimes & { codeSent: boolean }>('/auth/partner/signup/otp', { method: 'POST', body: JSON.stringify(input) }),
      signUp: (input) => start('/auth/partner/signup', input),
      async request<T>(path: string, init?: RequestInit) {
        try {
          return await apiFetch<T>(`/partner${path}`, init, token);
        } catch (error) {
          if (error instanceof ApiError && error.status === 401) signOut();
          throw error;
        }
      },
    };
  }, [token, signOut]);

  return <SessionContext value={session}>{children}</SessionContext>;
}

export function useSession() {
  const session = use(SessionContext);
  if (!session) throw new Error('useSession must be used inside <SessionProvider>');
  return session;
}
