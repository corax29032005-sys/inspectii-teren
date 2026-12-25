import { useSyncExternalStore } from 'react';

// Sesiunea stă în localStorage, ca să existe și după o reîncărcare fără rețea.
// { token, user, expired }. „expired” oprește trimiterea, dar nu ascunde datele de pe dispozitiv.
const KEY = 'inspectii-sesiune';
const read = () => {
  try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; }
};

let session = read();
const listeners = new Set();
const emit = () => { for (const listener of listeners) listener(); };

export function setSession(next) {
  session = next;
  if (next) localStorage.setItem(KEY, JSON.stringify(next));
  else localStorage.removeItem(KEY);
  emit();
}
export const markExpired = () => { if (session && !session.expired) setSession({ ...session, expired: true }); };
export const getToken = () => session?.token;

// Autentificarea sau ieșirea din alt tab se vede și aici.
window.addEventListener('storage', (event) => {
  if (event.key === KEY || event.key === null) { session = read(); emit(); }
});

const subscribe = (listener) => { listeners.add(listener); return () => listeners.delete(listener); };
export const useSession = () => useSyncExternalStore(subscribe, () => session);
