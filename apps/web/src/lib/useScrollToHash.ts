import { useEffect, useRef } from "react";

/**
 * Scrolls to the element with `id` once, when the page was opened with
 * `#<id>` in its address (for example from an alert) and `isReady` says the
 * section has loaded. Reads the browser address directly, so it works in
 * components that are also used outside a router. Runs once per page visit, so
 * later updates do not pull the owner back.
 */
export function useScrollToHash(id: string, isReady: boolean): void {
  const done = useRef(false);

  useEffect(() => {
    if (!isReady || done.current || window.location.hash !== `#${id}`) return;
    const target = document.getElementById(id);
    if (!target) return;
    done.current = true;
    target.scrollIntoView?.({ block: "start" });
  }, [id, isReady]);
}

/**
 * When a link points to a section of the page that is already open (for
 * example an alert for the approval inbox tapped while on Fleet), the page does
 * not load again, so scroll to the section after the address changes.
 */
export function scrollToSectionIfSamePage(target: string): void {
  const url = new URL(target, window.location.origin);
  if (url.pathname !== window.location.pathname || !url.hash) return;
  window.setTimeout(() => {
    document.getElementById(decodeURIComponent(url.hash.slice(1)))?.scrollIntoView?.({ block: "start" });
  }, 0);
}
