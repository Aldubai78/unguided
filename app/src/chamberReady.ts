// chamberReady — one-shot "Chamber screen is painted" signal.
//
// The Chamber entry ritual (AppHeader → ChamberEntryOverlay) resolves while an
// OPAQUE overlay covers the screen, then navigates to the Chamber route. But the
// Chamber screen (ChamberLanding) mounts in a loading state and only paints its
// lobby after a useEffect fetch. If the overlay hides on a fixed timer (250ms),
// the route may not have painted yet → the Home menu underneath is visible for a
// frame (the "main menu flashes, then chamber" bug).
//
// Fix: the overlay stays fully opaque until ChamberLanding says it's ready. This
// tiny module is the connection, because the overlay lives in AppHeader and the
// chamber is a separate screen — they share no direct prop. Single listener,
// one-shot: the overlay subscribes right before navigating; ChamberLanding calls
// signalChamberReady() once after its first non-loading render; the overlay
// hides when fired. A caller-side safety timer (see ChamberEntryOverlay) bounds
// the wait so a missed signal (e.g. fetch error) can't strand the overlay.
//
// The module holds no per-screen state — it's a plain one-shot relay. A new
// entry always subscribes a fresh listener, so stale listeners from a previous
// entry can't misfire (the prior one was already nulled when it fired or was
// cleaned up on unmount).

let listener: (() => void) | null = null;

/**
 * Register the one-shot ready listener. Returns an unsubscribe fn (nulls the
 * listener) — call it on unmount so a stale overlay can't react to a later
 * entry. Returns a new listener each call; only the latest is honored.
 */
export const onChamberReady = (fn: () => void): (() => void) => {
  listener = fn;
  return () => {
    if (listener === fn) listener = null;
  };
};

/**
 * Fire the ready signal once and clear it. Called by ChamberLanding after its
 * first non-loading render. No-op if no listener is registered (e.g. the user
 * entered the Chamber by a path that didn't subscribe).
 */
export const signalChamberReady = (): void => {
  if (listener) {
    const l = listener;
    listener = null;
    l();
  }
};
