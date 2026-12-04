// No-op Vision provider for Phase 1 (pure offline CV + PP-OCRv6).
//
// Local LFM 2.5 VL 450M has been removed so "Siapkan offline" finishes
// immediately with only PP-OCRv6 (zero extra download, zero CPU hang).
// Kept as a lightweight root provider so Phase 2 (optional online Cloud Vision
// API, e.g. Gemini Flash) can plug in cleanly without changing app layout.

import { createContext, useContext, type ReactNode } from "react";

export type DownloadedVlmModel = null;

export type VlmState = {
  isReady: boolean;
  downloadProgress: number; // 0..100
  error: unknown;
  model: DownloadedVlmModel;
  retry: () => void;
};

const READY_NOOP: VlmState = {
  isReady: true,
  downloadProgress: 100,
  error: null,
  model: null,
  retry: () => {},
};

const VlmContext = createContext<VlmState>(READY_NOOP);

export function VlmProvider({ children }: { children: ReactNode }) {
  return <VlmContext.Provider value={READY_NOOP}>{children}</VlmContext.Provider>;
}

export function useVlm() {
  return useContext(VlmContext);
}
