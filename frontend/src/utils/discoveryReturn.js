// The single return choice is a boolean in this tab's router state.
// Never copy a location object, search terms, identifiers or arbitrary URLs.
const nearby = Object.freeze({ findCharger: true });

export function fromProtectedPage(pathname) {
  return typeof pathname === "string" && /^\/discover\/*$/i.test(pathname)
    ? nearby
    : null;
}

export function discoveryReturn(state) {
  return state && typeof state === "object" && !Array.isArray(state) &&
    Object.hasOwn(state, "findCharger") && state.findCharger === true
    ? nearby
    : null;
}

// Keep the choice for verification, then consume it at the final destination.
// Authentication and email verification are checked separately by ProtectedRoute.
export function afterSignIn(isVerified, state) {
  const intent = discoveryReturn(state);
  if (isVerified !== true) return { to: "/verify", state: intent };
  return { to: intent ? "/discover" : "/", state: null };
}
