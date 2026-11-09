import * as SecureStore from 'expo-secure-store';
import { createContext, use, useCallback, useMemo, useState, type PropsWithChildren } from 'react';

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

type Session = {
  token: string | null;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (input: SignUpInput) => Promise<void>;
  signOut: () => void;
  request: <T>(path: string, init?: RequestInit) => Promise<T>;
};

const SessionContext = createContext<Session | null>(null);

export function SessionProvider({ children }: PropsWithChildren) {
  const [token, setToken] = useState(() => SecureStore.getItem(TOKEN_KEY));

  const signOut = useCallback(() => {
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
