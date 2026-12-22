import { useRef } from 'react';

/**
 * The points an account has once the match is over, for the end window. The settlement comes before the message that the
 * match has ended, so the account may or may not have the change in it by then: adding the change to whatever the
 * account says counts it twice. Compared with what the account had as the match began, it is counted once.
 */
export function useSettledPoints(phase: string, accountPoints: number, change: number): number {
  const live = phase !== 'ended' && phase !== 'lobby';
  const began = useRef({ live: false, points: accountPoints });
  if (live && !began.current.live) began.current.points = accountPoints;
  began.current.live = live;
  return accountPoints !== began.current.points ? accountPoints : Math.max(0, began.current.points + change);
}
