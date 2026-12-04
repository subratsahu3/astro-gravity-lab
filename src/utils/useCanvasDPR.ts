import { useEffect, useState } from 'react';

export interface CanvasDimensions {
  width: number;
  height: number;
  dpr: number;
}

/**
 * Observes a canvas wrapper element and keeps physical canvas dimensions
 * synchronized with CSS layout size * window.devicePixelRatio.
 */
export function useCanvasDPR(
  containerRef: React.RefObject<HTMLDivElement | null>,
  aspectRatio: number = 1
): CanvasDimensions {
  const [dims, setDims] = useState<CanvasDimensions>({
    width: 600,
    height: Math.round(600 / aspectRatio),
    dpr: typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2.5) : 1,
  });

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const update = () => {
      const rect = el.getBoundingClientRect();
      const width = Math.max(260, Math.floor(rect.width));
      const height = Math.max(200, Math.floor(width / aspectRatio));
      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      setDims({ width, height, dpr });
    };

    update();

    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(update);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, [containerRef, aspectRatio]);

  return dims;
}
