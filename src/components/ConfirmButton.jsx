import { useEffect, useState } from 'react';

// Asks for a second tap before doing something that cannot be undone.
export default function ConfirmButton({ children, confirmLabel, onConfirm, className = 'action-button danger', 'aria-label': label, ...props }) {
  const [asking, setAsking] = useState(false);

  useEffect(() => {
    if (!asking) return undefined;
    const timer = window.setTimeout(() => setAsking(false), 5000);
    return () => window.clearTimeout(timer);
  }, [asking]);

  const handleClick = (event) => {
    event.stopPropagation();
    if (asking) onConfirm();
    setAsking(!asking);
  };

  return (
    <button {...props} className={className} type="button" onClick={handleClick} aria-label={asking ? confirmLabel : label} aria-live="polite" data-no-swipe>
      {asking ? confirmLabel : children}
    </button>
  );
}
