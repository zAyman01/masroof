"use client";

import { useEffect, useState } from "react";

/**
 * Shared 60-second resend/retry countdown timer for auth forms.
 */
export function useCooldown(initialSec = 0) {
  const [secondsLeft, setSecondsLeft] = useState(initialSec);

  useEffect(() => {
    if (secondsLeft <= 0) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [secondsLeft]);

  return {
    secondsLeft,
    active: secondsLeft > 0,
    start: (seconds = 60) => setSecondsLeft(Math.max(1, seconds)),
  };
}
