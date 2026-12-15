/** Keep account forms in one document so Clerk does not cold-start per route. */
export function navigateAccountPage(to: string, replace = false) {
  const destination = new URL(to, window.location.href);
  if (destination.origin !== window.location.origin) {
    window.location.assign(destination.href);
    return;
  }
  window.history[replace ? "replaceState" : "pushState"](
    null,
    "",
    destination.href,
  );
  window.dispatchEvent(new PopStateEvent("popstate"));
}

export function subscribeAccountLocation(listener: () => void) {
  window.addEventListener("popstate", listener);
  return () => window.removeEventListener("popstate", listener);
}

export const accountLocation = () =>
  window.location.pathname + window.location.search;
