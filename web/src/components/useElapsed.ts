"use client";

import { useEffect, useState } from "react";

/** Seconds since `running` became true, for "waiting for the chain" messages. 0 while it is false. */
export function useElapsed(running: boolean): number {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!running) return;
    const started = Date.now();
    const tick = () => setSeconds(Math.floor((Date.now() - started) / 1000));
    tick();
    const t = setInterval(tick, 1000);
    return () => {
      clearInterval(t);
      setSeconds(0);
    };
  }, [running]);
  return seconds;
}

/** What to say while a real transaction is on its way: after a while, that it is the chain being slow. */
export const waitingText = (seconds: number, first = "Sending…") =>
  seconds < 8 ? first : seconds < 25 ? `Waiting for the chain… ${seconds} s` : `The testnet is confirming slowly right now… ${seconds} s`;
