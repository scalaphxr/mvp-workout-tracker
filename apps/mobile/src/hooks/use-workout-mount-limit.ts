import { useEffect, useState } from 'react';

const BATCH_SIZE = 2;

/** Paint the first exercises before mounting the rest, keeping any scroll target in the list. */
export function useWorkoutMountLimit(total: number, targetIndex: number) {
  const [limit, setLimit] = useState(BATCH_SIZE);
  if (targetIndex >= limit) setLimit(targetIndex + 1);
  const visible = Math.min(total, Math.max(limit, targetIndex + 1));

  useEffect(() => {
    if (visible >= total) return;
    let nextFrame = 0;
    const firstFrame = requestAnimationFrame(() => {
      nextFrame = requestAnimationFrame(() => {
        setLimit((previous) => Math.max(previous, Math.min(total, visible + BATCH_SIZE)));
      });
    });
    return () => {
      cancelAnimationFrame(firstFrame);
      if (nextFrame) cancelAnimationFrame(nextFrame);
    };
  }, [total, visible]);

  return visible;
}
