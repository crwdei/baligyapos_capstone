import 'react-native-url-polyfill/auto';
import * as SecureStore from 'expo-secure-store';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { SQLiteDatabase } from 'expo-sqlite';

// React Native specific secure storage adapter for Supabase
const ExpoSecureStoreAdapter = {
  getItem: (key: string) => {
    return SecureStore.getItemAsync(key);
  },
  setItem: (key: string, value: string) => {
    return SecureStore.setItemAsync(key, value);
  },
  removeItem: (key: string) => {
    return SecureStore.deleteItemAsync(key);
  },
};

let supabaseInstance: SupabaseClient | null = null;
let configuredUrl = '';
let configuredKey = '';

export async function getSupabaseClient(): Promise<SupabaseClient | null> {
  const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
  const key = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !key) {
    return null; // Not configured in .env
  }

  // Reuse instance if URL/key haven't changed
  if (supabaseInstance && configuredUrl === url && configuredKey === key) {
    return supabaseInstance;
  }

  // Otherwise, create a new client
  supabaseInstance = createClient(url, key, {
    auth: {
      storage: ExpoSecureStoreAdapter as any,
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: false,
    },
  });
  
  configuredUrl = url;
  configuredKey = key;

  return supabaseInstance;
}
