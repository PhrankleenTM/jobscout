// Counts a number up to its new value, without moving when reduced motion is on.
import { useEffect, useRef, useState } from "react";

export default function CountUp({ value, duration = 700 }: { value: number; duration?: number }) {
  // Start at zero so the first render counts up too, even when the data was
  // already loaded before this screen mounted.
  const [shown, setShown] = useState(0);
  const shownRef = useRef(0);

  useEffect(() => {
    const begin = shownRef.current;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduce || begin === value) {
      shownRef.current = value;
      setShown(value);
      return;
    }
    const delta = value - begin;
    const start = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / duration);
      const next = Math.round(begin + delta * (1 - Math.pow(1 - progress, 3)));
      shownRef.current = next;
      setShown(next);
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value, duration]);

  return <>{shown}</>;
}
