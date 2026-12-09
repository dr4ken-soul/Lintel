'use client';

import { createContext, useContext, useEffect, useMemo, useReducer, type ReactNode } from 'react';
import { initialState, stateReducer, type LintelAction, type LintelState } from '@/lib/state/store';

interface LintelContextValue {
  state: LintelState;
  dispatch: (action: LintelAction) => void;
}

const LintelContext = createContext<LintelContextValue | null>(null);

/** How often the shared network probe refreshes the global state. */
const PROBE_INTERVAL_MS = 30_000;

/**
 * Global client state provider shared by every route.
 *
 * The provider owns the single network probe: the header badge and the
 * footer colophon both read the same `/api/health` result, so the chrome
 * can never show two different stories about the chain.
 */
export function StateProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(stateReducer, initialState);

  useEffect(() => {
    let cancelled = false;

    async function probe() {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 12_000);
        const response = await fetch('/api/health', { signal: controller.signal });
        clearTimeout(timer);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const json = (await response.json()) as {
          network?: { state?: 'live' | 'offline'; blockHeight?: number; chainId?: string };
          realm?: { package?: string; codeExecutionDisabled?: boolean };
        };
        if (cancelled) return;
        dispatch({
          type: 'network/status',
          payload: {
            state: json.network?.state === 'live' ? 'live' : 'offline',
            blockHeight: json.network?.blockHeight ?? 0,
            chainId: json.network?.chainId ?? '',
            realmPackage: json.realm?.package ?? '',
            codeExecutionDisabled: json.realm?.codeExecutionDisabled ?? false,
          },
        });
      } catch {
        if (!cancelled) {
          dispatch({ type: 'network/status', payload: { state: 'offline', blockHeight: 0, chainId: '' } });
        }
      }
    }

    void probe();
    const interval = setInterval(probe, PROBE_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, []);

  const value = useMemo(() => ({ state, dispatch }), [state]);
  return <LintelContext.Provider value={value}>{children}</LintelContext.Provider>;
}

export function useLintel(): LintelContextValue {
  const context = useContext(LintelContext);
  if (!context) throw new Error('useLintel must be used inside <StateProvider>');
  return context;
}
