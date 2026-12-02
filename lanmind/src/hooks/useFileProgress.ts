import { useCallback, useEffect, useRef, useState } from 'react';

export interface FileProgress {
  name?: string;
  index?: number;
  count?: number;
  loaded?: number;
  total?: number;
}

export type ReportFileProgress = (progress: FileProgress) => void;

export function useFileProgress(scope?: string) {
  const [progress, setProgress] = useState<FileProgress | null>(null);
  const active = useRef<object | null>(null);

  const reset = useCallback(() => {
    active.current = null;
    setProgress(null);
  }, []);

  useEffect(() => {
    setProgress(null);
    return () => { active.current = null; };
  }, [scope]);

  const run = useCallback(async (work: (report: ReportFileProgress, isCurrent: () => boolean) => Promise<void>) => {
    if (active.current) return;
    const operation = {};
    active.current = operation;
    const isCurrent = () => active.current === operation;
    setProgress({});
    try {
      await work((next) => { if (isCurrent()) setProgress(next); }, isCurrent);
    } finally {
      if (isCurrent()) {
        active.current = null;
        setProgress(null);
      }
    }
  }, []);

  return { progress, run, reset };
}
