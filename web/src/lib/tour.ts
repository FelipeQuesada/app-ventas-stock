export const TOUR_EVENT = 'controlplus-tour';

const TOUR_KEY_PREFIX = 'controlplus.tourSeen.';
const NEW_ACCOUNT_MS = 60 * 24 * 60 * 60 * 1000;

export function tourStorageKey(uid: string): string {
  return `${TOUR_KEY_PREFIX}${uid}`;
}

export function hasSeenTour(uid: string): boolean {
  try {
    return localStorage.getItem(tourStorageKey(uid)) === '1';
  } catch {
    return true;
  }
}

export function markTourSeen(uid: string): void {
  try {
    localStorage.setItem(tourStorageKey(uid), '1');
  } catch {
    // ignore
  }
}

export function resetTourSeen(uid: string): void {
  try {
    localStorage.removeItem(tourStorageKey(uid));
    sessionStorage.setItem('controlplus.tourReplay', uid);
  } catch {
    // ignore
  }
  window.dispatchEvent(new Event(TOUR_EVENT));
}

export function hasTourReplay(uid: string): boolean {
  try {
    return sessionStorage.getItem('controlplus.tourReplay') === uid;
  } catch {
    return false;
  }
}

export function clearTourReplay(): void {
  try {
    sessionStorage.removeItem('controlplus.tourReplay');
  } catch {
    // ignore
  }
}

export function isNewAccount(createdAt: Date | undefined, authCreatedAt?: string | null): boolean {
  const fromAuth = authCreatedAt ? new Date(authCreatedAt) : null;
  const created =
    createdAt && !Number.isNaN(createdAt.getTime())
      ? createdAt
      : fromAuth && !Number.isNaN(fromAuth.getTime())
        ? fromAuth
        : null;
  if (!created) return true;
  return Date.now() - created.getTime() <= NEW_ACCOUNT_MS;
}
