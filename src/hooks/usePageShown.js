import { useEffect, useState } from 'react';

const SLIDE_AWAY_MS = 500;

// Follows a tab's active flag, but stays true while the page slides out of view,
// so nothing on it snaps back to its resting pose where it can still be seen.
export default function usePageShown(active) {
  const [shown, setShown] = useState(active);

  useEffect(() => {
    if (active) {
      setShown(true);
      return undefined;
    }
    const timer = window.setTimeout(() => setShown(false), SLIDE_AWAY_MS);
    return () => window.clearTimeout(timer);
  }, [active]);

  return shown;
}
