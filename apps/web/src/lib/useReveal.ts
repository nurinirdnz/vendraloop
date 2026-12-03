import { useEffect } from "react";

/** Maximum number of siblings to stagger inside one `[data-reveal-group]`. */
const MAX_STAGGER_INDEX = 5;

/** Tracks whether the initial app view has already completed its first-load reveal. */
let hasRevealedOnce = false;

/**
 * Runs one-shot page-load and scroll reveals across the active route, including
 * sections that mount asynchronously after auth, Supabase, or lazy-load checks.
 *
 * - First app load: reveals `[data-reveal="load"]` via two nested animation
 *   frames so the hidden start state paints before smoothly fading and rising in.
 * - Subsequent tab switches: applies `reveal-quick` and `is-in` immediately so
 *   above-the-fold content never flashes blank, using a short opacity-only fade.
 * - Below-the-fold `[data-reveal]` elements use `IntersectionObserver`
 *   (`rootMargin: 0px 0px -15% 0px`) and unobserve after their first trigger.
 */
export function useRevealOnRoute(routeKey: string): void {
  useEffect(() => {
    const isFirstLoad = !hasRevealedOnce;
    const frameIds: number[] = [];
    const observed = new WeakSet<HTMLElement>();

    const observer =
      typeof IntersectionObserver !== "undefined"
        ? new IntersectionObserver(
            (entries) => {
              entries.forEach((entry) => {
                if (!entry.isIntersecting) return;
                entry.target.classList.add("is-in");
                observer?.unobserve(entry.target);
              });
            },
            { rootMargin: "0px 0px -15% 0px", threshold: 0 },
          )
        : null;

    const scan = (): void => {
      document.querySelectorAll<HTMLElement>("[data-reveal-group]").forEach((group) => {
        Array.from(group.children).forEach((child, index) => {
          if (child instanceof HTMLElement) {
            child.style.setProperty("--i", String(Math.min(index, MAX_STAGGER_INDEX)));
          }
        });
      });

      document.querySelectorAll<HTMLElement>("[data-reveal]:not(.is-in)").forEach((el) => {
        if (observed.has(el)) return;
        observed.add(el);

        if (el.dataset.reveal === "load") {
          if (!isFirstLoad || typeof requestAnimationFrame === "undefined") {
            el.classList.add("reveal-quick", "is-in");
            return;
          }
          const outerId = window.requestAnimationFrame(() => {
            const innerId = window.requestAnimationFrame(() => {
              el.classList.add("is-in");
            });
            frameIds.push(innerId);
          });
          frameIds.push(outerId);
          return;
        }

        if (observer === null) {
          el.classList.add("is-in");
          return;
        }
        observer.observe(el);
      });
    };

    scan();

    const target = document.querySelector("main") ?? document.body;
    const mutationObserver =
      typeof MutationObserver !== "undefined"
        ? new MutationObserver(() => scan())
        : null;
    mutationObserver?.observe(target, { childList: true, subtree: true });

    return () => {
      hasRevealedOnce = true;
      frameIds.forEach((id) => window.cancelAnimationFrame(id));
      observer?.disconnect();
      mutationObserver?.disconnect();
    };
  }, [routeKey]);
}
