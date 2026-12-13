'use client';
import { useEffect, useRef } from 'react';

/*
 * Android's back button. The page holds the one native listener: Capacitor
 * calls every listener, so a second one could not stop the page's from
 * leaving the app. A screen that replaces the page takes the button with
 * useBack while it is mounted; the one mounted last decides.
 */

const taken: (() => void)[] = [];

// For the page's listener: the screen that took the button, or `fallback`.
export function back(fallback: () => void) {
  (taken.at(-1) ?? fallback)();
}

export function useBack(handler: () => void) {
  const latest = useRef(handler);
  useEffect(() => {
    latest.current = handler;
  });
  useEffect(() => {
    const call = () => latest.current();
    taken.push(call);
    return () => {
      taken.splice(taken.indexOf(call), 1);
    };
  }, []);
}
