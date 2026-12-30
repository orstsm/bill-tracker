import { useState } from 'react';

const STORAGE_KEY = 'billy_motion';

function readChoice() {
  try {
    return localStorage.getItem(STORAGE_KEY) !== 'off';
  } catch {
    return true;
  }
}

// Billy has his own switch, remembered on this device. The phone's Reduce Motion
// setting still calms the rest of the app, but does not decide for him: he is
// small, stays in one spot of the page, and plays once.
export default function useBillyMotion() {
  const [moves, setMoves] = useState(readChoice);

  const toggle = () => {
    const next = !moves;
    setMoves(next);
    try {
      localStorage.setItem(STORAGE_KEY, next ? 'on' : 'off');
    } catch {
      // Private browsing can refuse storage. The choice then lasts until the app closes.
    }
  };

  return [moves, toggle];
}
