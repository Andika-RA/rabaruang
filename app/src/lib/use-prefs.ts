// Settings saved in a small JSON file on the phone, shared by every screen.

import { File, Paths } from "expo-file-system";
import { useSyncExternalStore } from "react";
import { DEFAULT_PREFS, parsePrefs, type Prefs } from "./prefs";

const file = new File(Paths.document, "prefs.json");

function read(): Prefs {
  try {
    return parsePrefs(file.exists ? file.textSync() : null);
  } catch {
    return DEFAULT_PREFS;
  }
}

let current = read();
const listeners = new Set<() => void>();

export const getPrefs = () => current;

export function setPrefs(change: Partial<Prefs>) {
  current = { ...current, ...change };
  try {
    file.write(JSON.stringify(current));
  } catch {
    // Not saved: the setting still holds until the app closes.
  }
  listeners.forEach((listener) => listener());
}

export function usePrefs(): Prefs {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getPrefs,
  );
}
