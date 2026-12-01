# Chart

Stack: React Native 0.88.1, Expo SDK 58, Expo Router 58, NativeWind 4, Zustand 5, Reanimated 4, Supabase
Platforms: iOS, Android (portrait phone app; Expo web is preview-only, not a shipping target)
Visits: on

## Top tasks
1. Snap, scan, type, or repeat a meal and check how it fits today (starts on `Today` or `Snap` -> `Review`)
2. Check today's remaining calories and macros at a glance (starts on `Today`)
3. Log water or ask Sia what to eat next (starts on `Today`, `Water`, or Sia Coach)

## Users and context
Everyday calorie and macro trackers (broad audience, including local/Filipino meals), using a phone in portrait — typically one-handed at the table right before eating or quickly on the go.

## Brand
- Color: Colorpoint light palette (`src/theme/palette.js`) — cream `#FBF6EE` canvas, `#FFFFFF` cards, `#EADFCF` lines, cocoa points `#3A2720` / `#241813`, shutter emerald `#10B981`, eye green `#22E592`, leaf `#7DDB6A` / `#3E9B4F`, water `#2B78B8`, over `#B42318` (supersedes older dark-theme notes in `GEMINI.md`)
- Type: `Outfit` (`700`/`800`) for display headings and key numbers; `Plus Jakarta Sans` (`500`/`600`/`700`) for body, labels, and controls
- Keep: Light-only Colorpoint look, 2D Siamese cat mascot **Sia** (aperture-eye motif, card peeks, paw overhangs, expressions), and the warm cream-and-cocoa contrast system tested in `src/theme/__tests__/contrast.test.ts`

## Accepted
- `light-only`: App stays intentionally light-only (`userInterfaceStyle: "light"`) to preserve the Siamese cream-and-cocoa coat; no dark mode required (owner, 2026-12-01)
- `mobile-only`: Web build is not a shipping target; review and treat strictly for iOS and Android phones (owner, 2026-12-01)

## Off limits
- None (keep Supabase Edge Function boundary, nutrition math, and mandatory Review-before-Save flow intact)
