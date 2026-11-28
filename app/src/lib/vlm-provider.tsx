// Upfront offline manager for the lightweight on-device VLM (Liquid AI LFM 2.5
// VL 450M) via react-native-executorch. Mirrors OcrProvider: lives above the
// navigator in _layout.tsx so theme changes never re-download it, downloads
// once during initial "Siapkan offline" setup, and caches weights on disk
// without holding KV-cache RAM when idle.

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { download, models } from "react-native-executorch";
import { EMULATOR } from "./ocr";

export type DownloadedVlmModel = Awaited<ReturnType<typeof download>>;

export type VlmState = {
  isReady: boolean;
  downloadProgress: number; // 0..100
  error: unknown;
  model: DownloadedVlmModel | null;
  retry: () => void;
};

const VlmContext = createContext<VlmState>({
  isReady: false,
  downloadProgress: 0,
  error: null,
  model: null,
  retry: () => {},
});

export function VlmProvider({ children }: { children: ReactNode }) {
  const [model, setModel] = useState<DownloadedVlmModel | null>(null);
  const [downloadProgress, setDownloadProgress] = useState(0);
  const [error, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  const active = useRef(true);

  const retry = useCallback(() => {
    setError(null);
    setDownloadProgress(0);
    setAttempt((n) => n + 1);
  }, []);

  useEffect(() => {
    active.current = true;
    if (EMULATOR) return;
    const ctrl = new AbortController();
    download(models.llm.LFM2_5_VL_450M.DEFAULT, {
      signal: ctrl.signal,
      onProgress: (p) => {
        if (!active.current) return;
        const pct = p <= 1 ? p * 100 : p;
        setDownloadProgress(Math.max(0, Math.min(100, pct)));
      },
    })
      .then((resolved) => {
        if (!active.current) return;
        setDownloadProgress(100);
        setModel(resolved);
        setError(null);
      })
      .catch((e) => {
        if (!active.current || ctrl.signal.aborted) return;
        setError(e);
      });
    return () => {
      active.current = false;
      ctrl.abort();
    };
  }, [attempt]);

  return (
    <VlmContext.Provider value={{ isReady: !!model, downloadProgress, error, model, retry }}>
      {children}
    </VlmContext.Provider>
  );
}

export function useVlm() {
  return useContext(VlmContext);
}
