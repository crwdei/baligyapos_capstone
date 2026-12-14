'use client';

import React, { createContext, useContext, useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';

export interface StoreMember {
  store_id: string;
  role: string;
  stores: {
    id: string;
    store_name: string;
    last_synced_at?: string | null;
  };
}

interface StoreContextType {
  stores: StoreMember[];
  currentStoreId: string | null;
  currentStoreName: string;
  currentRole: string | null;
  lastSyncedAt: string | null;
  setCurrentStoreId: (storeId: string) => void;
  loading: boolean;
}

const StoreContext = createContext<StoreContextType>({
  stores: [],
  currentStoreId: null,
  currentStoreName: 'My Store',
  currentRole: null,
  lastSyncedAt: null,
  setCurrentStoreId: () => {},
  loading: true,
});

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [stores, setStores] = useState<StoreMember[]>([]);
  const [currentStoreId, setCurrentStoreIdState] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function initStore(userSession?: any) {
      setLoading(true);
      const session = userSession !== undefined ? userSession : (await supabase.auth.getSession()).data.session;
      if (!session) {
        setStores([]);
        setCurrentStoreIdState(null);
        setLoading(false);
        return;
      }

      // Query store memberships with joined store details
      const { data, error } = await supabase
        .from('store_members')
        .select('store_id, role, stores(id, store_name, last_synced_at)')
        .eq('user_id', session.user.id);

      if (error || !data || data.length === 0) {
        setStores([]);
        setCurrentStoreIdState(null);
        setLoading(false);
        return;
      }

      const formattedStores: StoreMember[] = data.map((item: any) => ({
        store_id: item.store_id,
        role: item.role,
        stores: Array.isArray(item.stores) ? item.stores[0] : item.stores,
      }));

      setStores(formattedStores);

      // Check URL search params for ?store_id=...
      const urlParams = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
      const targetStoreId = urlParams?.get('store_id');

      // Check saved localStorage preference
      const savedStoreId = typeof window !== 'undefined' ? localStorage.getItem('baligya_selected_store_id') : null;

      let selectedId: string | null = null;

      if (targetStoreId && formattedStores.some(s => s.store_id === targetStoreId)) {
        selectedId = targetStoreId;
      } else if (savedStoreId && formattedStores.some(s => s.store_id === savedStoreId)) {
        selectedId = savedStoreId;
      } else {
        selectedId = formattedStores[0].store_id;
      }

      setCurrentStoreIdState(selectedId);
      if (selectedId && typeof window !== 'undefined') {
        localStorage.setItem('baligya_selected_store_id', selectedId);
      }
      setLoading(false);
    }

    initStore();

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      initStore(session);
    });

    return () => {
      subscription.unsubscribe();
    };
  }, []);

  const setCurrentStoreId = (storeId: string) => {
    setCurrentStoreIdState(storeId);
    if (typeof window !== 'undefined') {
      localStorage.setItem('baligya_selected_store_id', storeId);
    }
  };

  const activeMember = stores.find(s => s.store_id === currentStoreId);
  const currentStoreName = activeMember?.stores?.store_name || 'My Store';
  const currentRole = activeMember?.role || null;
  const lastSyncedAt = activeMember?.stores?.last_synced_at || null;

  return (
    <StoreContext.Provider
      value={{
        stores,
        currentStoreId,
        currentStoreName,
        currentRole,
        lastSyncedAt,
        setCurrentStoreId,
        loading,
      }}
    >
      {children}
    </StoreContext.Provider>
  );
}

export function useStore() {
  return useContext(StoreContext);
}
