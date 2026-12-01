import { useContext } from 'react';
import { SafeAreaInsetsContext, type EdgeInsets } from 'react-native-safe-area-context';

const ZERO: EdgeInsets = { top: 0, right: 0, bottom: 0, left: 0 };

/** Safe-area insets with a zero fallback when rendered outside a SafeAreaProvider (e.g. unit tests). */
export function useSafeInsets(): EdgeInsets {
  return useContext(SafeAreaInsetsContext) ?? ZERO;
}
