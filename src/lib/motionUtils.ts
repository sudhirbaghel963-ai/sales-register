import { useState, useEffect, useRef, useCallback } from 'react';

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Coordinates smooth fade-out of the previous page followed by subtle
 * upward fade-in (10px -> 0) of the incoming page without re-animating on
 * ordinary component re-renders.
 */
export function useAnimatedTabTransition(targetTab: string, exitMs = 300) {
  const [displayedTab, setDisplayedTab] = useState(targetTab);

  useEffect(() => {
    if (targetTab === displayedTab) {
      return;
    }

    const delay = prefersReducedMotion() ? 0 : exitMs;
    const timer = setTimeout(() => {
      setDisplayedTab(targetTab);
    }, delay);

    return () => clearTimeout(timer);
  }, [targetTab, displayedTab, exitMs]);

  const isTransitioning = targetTab !== displayedTab;
  return {
    displayedTab,
    isTransitioning,
    pageClassName: isTransitioning ? 'vm-page-exit' : 'vm-page-enter',
  };
}

/**
 * Keeps an overlay mounted briefly while its exit animation finishes
 * when `isOpen` changes from true to false.
 */
export function usePresence(isOpen: boolean, exitMs = 350) {
  const [renderOpen, setRenderOpen] = useState(isOpen);
  const wasOpenRef = useRef(isOpen);

  useEffect(() => {
    if (isOpen) {
      wasOpenRef.current = true;
      const raf = requestAnimationFrame(() => setRenderOpen(true));
      return () => cancelAnimationFrame(raf);
    }

    if (wasOpenRef.current) {
      wasOpenRef.current = false;
      const delay = prefersReducedMotion() ? 0 : exitMs;
      const timer = setTimeout(() => setRenderOpen(false), delay);
      return () => clearTimeout(timer);
    }
  }, [isOpen, exitMs]);

  return {
    mounted: isOpen || renderOpen,
    isExiting: !isOpen && renderOpen,
  };
}

/**
 * Unified open/close overlay presence + requestClose handler:
 * - If parent flips `isOpen` false directly (e.g. after submit), waits `exitMs` to unmount.
 * - If user clicks close/backdrop (`requestClose`), plays exit for `exitMs`, then invokes
 *   `onClose()` and immediately marks exit done so there is NEVER a double-delay.
 */
export function useOverlayTransition(isOpen: boolean, onClose: () => void, exitMs = 350) {
  const [renderOpen, setRenderOpen] = useState(isOpen);
  const [isClosing, setIsClosing] = useState(false);
  const wasOpenRef = useRef(isOpen);
  const skipNextExitRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (isOpen) {
      wasOpenRef.current = true;
      skipNextExitRef.current = false;
      const raf = requestAnimationFrame(() => {
        setRenderOpen(true);
        setIsClosing(false);
      });
      return () => cancelAnimationFrame(raf);
    }

    if (wasOpenRef.current) {
      wasOpenRef.current = false;
      if (skipNextExitRef.current || prefersReducedMotion()) {
        skipNextExitRef.current = false;
        const raf = requestAnimationFrame(() => {
          setRenderOpen(false);
          setIsClosing(false);
        });
        return () => cancelAnimationFrame(raf);
      }

      const timer = setTimeout(() => {
        setRenderOpen(false);
        setIsClosing(false);
      }, exitMs);
      return () => clearTimeout(timer);
    }
  }, [isOpen, exitMs]);

  useEffect(() => {
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
    };
  }, []);

  const requestClose = useCallback(() => {
    if (isClosing) return;
    if (prefersReducedMotion()) {
      skipNextExitRef.current = true;
      onCloseRef.current();
      return;
    }
    setIsClosing(true);
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      skipNextExitRef.current = true;
      setRenderOpen(false);
      setIsClosing(false);
      onCloseRef.current();
    }, exitMs);
  }, [isClosing, exitMs]);

  return {
    mounted: isOpen || renderOpen,
    exiting: isClosing || (!isOpen && renderOpen),
    requestClose,
  };
}
