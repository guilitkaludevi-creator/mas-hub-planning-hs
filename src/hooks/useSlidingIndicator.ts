import { useCallback, useEffect, useRef, useState } from 'react';

interface IndicatorRect {
  left: number;
  width: number;
  visible: boolean;
}

/**
 * Suit la position et la largeur du bouton actif dans un conteneur segmenté
 * pour animer une pilule de sélection par transformation GPU (transform + width).
 */
export function useSlidingIndicator(activeKey: string) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [rect, setRect] = useState<IndicatorRect>({ left: 0, width: 0, visible: false });

  const measure = useCallback(() => {
    const container = containerRef.current;
    if (!container) return;
    const activeEl = container.querySelector<HTMLElement>(
      '[aria-current="page"], [aria-selected="true"], .is-active'
    );
    if (!activeEl) {
      setRect((prev) => (prev.visible ? { ...prev, visible: false } : prev));
      return;
    }
    const left = activeEl.offsetLeft;
    const width = activeEl.offsetWidth;
    setRect((prev) => {
      if (prev.visible && prev.left === left && prev.width === width) {
        return prev;
      }
      return { left, width, visible: width > 0 };
    });
  }, []);

  useEffect(() => {
    const frame = window.requestAnimationFrame(measure);
    return () => window.cancelAnimationFrame(frame);
  }, [activeKey, measure]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const observer = new ResizeObserver(() => {
      window.requestAnimationFrame(measure);
    });
    observer.observe(container);
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [measure]);

  return { containerRef, rect, remeasure: measure };
}
