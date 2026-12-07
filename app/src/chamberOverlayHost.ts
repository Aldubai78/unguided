// chamberOverlayHost — a tiny module-level handle registry.
//
// WHY: the Chamber descent overlay (ChamberEntryOverlay) must render at the
// APP ROOT (after the NavigationContainer) so it can paint ABOVE every screen
// — including the Chamber screen itself. A plain <View> can't hold up iOS's
// screen swap the way a native <Modal> does (see the 6s diagnostic test on
// 2026-12-07: with a <Modal>, Home flashed even after 6s because iOS held the
// screen change until the modal closed). So the overlay lives in App.tsx.
//
// But the code that *triggers* the descent (AppHeader, which is part of the
// Home screen) needs to call overlay.open(...). It can't reach a root-level
// component via a local ref. This host is the bridge: App.tsx registers the
// handle on mount, AppHeader reads it on demand.
//
// Null-safe: before App.tsx mounts (or during an unmount) chamberOverlay()
// returns null and the caller must bail.

import type { ChamberEntryHandle } from "../components/ChamberEntryOverlay";

let host: ChamberEntryHandle | null = null;

/** Called by the root-level ChamberEntryOverlay to register/deregister. */
export const setChamberOverlay = (h: ChamberEntryHandle | null): void => {
  host = h;
};

/** Read the live overlay handle, or null if it isn't mounted yet. */
export const chamberOverlay = (): ChamberEntryHandle | null => host;
