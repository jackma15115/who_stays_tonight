import { useSyncExternalStore } from 'react';

/**
 * Whether a request for people waits for people only, or lets colleagues (AI) fill the table when nobody else has come
 * within QUEUE_FILL_MS. Kept in the browser: the form keeps its choice.
 */
const KEY = 'ol_people_only';
const listeners = new Set<() => void>();
let only = (() => {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
})();

export const peopleOnly = {
  get: (): boolean => only,
  set(value: boolean): void {
    only = value;
    try {
      localStorage.setItem(KEY, value ? '1' : '0');
    } catch {
      /* for this visit only */
    }
    listeners.forEach((listener) => listener());
  },
};

export function usePeopleOnly(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    peopleOnly.get,
  );
}
