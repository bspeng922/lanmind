/**
 * useAppNavigation — Manages active view/project routing state and browser-like back/forward history.
 *
 * CALLING SPEC:
 *   useAppNavigation() -> {
 *     currentView, setCurrentView, selectedProjectId, setSelectedProjectId,
 *     taskListDateFilter, setTaskListDateFilter, canGoBack, canGoForward, handleGoBack, handleGoForward
 *   }
 */

import { useEffect, useRef, useState } from 'react';
import type { MainView } from '../components/Sidebar';

function resolveInitialView(): MainView {
  const hash = window.location.hash.replace('#', '').split('?')[0];
  if (hash === 'report') return 'llm_studio';
  if (hash.startsWith('ai/') || hash.startsWith('/ai/')) return 'ai';
  if (hash.startsWith('wiki/') || hash.startsWith('/wiki/')) return 'wiki';
  if (['inbox', 'today', 'upcoming', 'calendar', 'kanban', 'llm_studio', 'wiki', 'chat', 'ai', 'vault'].includes(hash)) {
    return hash as MainView;
  }
  return 'inbox';
}

export function useAppNavigation() {
  const [currentView, setCurrentView] = useState<MainView>(resolveInitialView);
  const [taskListDateFilter, setTaskListDateFilter] = useState<string | null>(null);
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);

  const [navState, setNavState] = useState<{
    entries: Array<{ view: MainView; projectId: string | null }>;
    index: number;
  }>(() => ({
    entries: [{ view: currentView, projectId: null }],
    index: 0,
  }));
  const isHistoryNavRef = useRef(false);

  useEffect(() => {
    if (isHistoryNavRef.current) {
      isHistoryNavRef.current = false;
      return;
    }
    setNavState((prev) => {
      const currentEntry = prev.entries[prev.index];
      if (currentEntry && currentEntry.view === currentView && currentEntry.projectId === selectedProjectId) {
        return prev;
      }
      const trimmed = prev.entries.slice(0, prev.index + 1);
      return {
        entries: [...trimmed, { view: currentView, projectId: selectedProjectId }],
        index: trimmed.length,
      };
    });
  }, [currentView, selectedProjectId]);

  const canGoBack = navState.index > 0;
  const canGoForward = navState.index < navState.entries.length - 1;

  const handleGoBack = () => {
    if (navState.index > 0) {
      const nextIndex = navState.index - 1;
      const target = navState.entries[nextIndex];
      if (target) {
        isHistoryNavRef.current = true;
        setNavState((prev) => ({ ...prev, index: nextIndex }));
        setSelectedProjectId(target.projectId);
        setTaskListDateFilter(null);
        setCurrentView(target.view);
      }
    }
  };

  const handleGoForward = () => {
    if (navState.index < navState.entries.length - 1) {
      const nextIndex = navState.index + 1;
      const target = navState.entries[nextIndex];
      if (target) {
        isHistoryNavRef.current = true;
        setNavState((prev) => ({ ...prev, index: nextIndex }));
        setSelectedProjectId(target.projectId);
        setTaskListDateFilter(null);
        setCurrentView(target.view);
      }
    }
  };

  return {
    currentView,
    setCurrentView,
    taskListDateFilter,
    setTaskListDateFilter,
    selectedProjectId,
    setSelectedProjectId,
    canGoBack,
    canGoForward,
    handleGoBack,
    handleGoForward,
  };
}
