import { useEffect, useMemo, useState } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { BookOpen } from 'lucide-react';
import { tr, useLocale } from '../../i18n';
import { useFeatures } from '../../modules/state';
import { ApiService } from '../../services/api';
import { getWorkspaceContext, sameWorkspace, type WorkspaceContext } from '../../utils/workspaceContext';
import { AI, type Conversation } from '../ai/aiClient';
import { aiConversationReferenceUrl } from '../ai/aiLinks';
import { navigateReferenceUrl, wikiReferenceUrl } from '../wiki/wikiLinks';
import { loadWikiState, searchWiki } from '../wiki/wikiStore';
import type { WikiDocument, WikiState } from '../wiki/wikiTypes';
import { defaultCommandIcons, type CommandItem } from './commandTypes';

interface SearchSource<T> {
  scope: WorkspaceContext | null;
  items: T[];
  failed?: boolean;
}

interface ConversationMatch {
  conversation: Pick<Conversation, 'id' | 'title'>;
  snippet: string;
}

function scopeIsCurrent(scope: WorkspaceContext | null) {
  return scope ? sameWorkspace(scope) : getWorkspaceContext() === null;
}

async function readWikiDocuments(scope: WorkspaceContext | null): Promise<WikiDocument[]> {
  if (!isTauri()) return loadWikiState(scope?.workspaceId, scope).documents;
  const state = await ApiService.getWorkspaceData('wiki') as WikiState | null;
  return state?.documents ?? [];
}

export function useCommandContentSearch(isOpen: boolean, query: string) {
  const { locale } = useLocale();
  const { wiki: wikiEnabled, ai: aiEnabled } = useFeatures();
  const [wiki, setWiki] = useState<SearchSource<WikiDocument> | null>(null);
  const [ai, setAi] = useState<(SearchSource<ConversationMatch> & { query: string }) | null>(null);

  useEffect(() => {
    setWiki(null);
    if (!isOpen || !wikiEnabled) return;
    const scope = getWorkspaceContext();
    let disposed = false;
    void readWikiDocuments(scope).then(
      (items) => { if (!disposed && scopeIsCurrent(scope)) setWiki({ scope, items }); },
      () => { if (!disposed && scopeIsCurrent(scope)) setWiki({ scope, items: [], failed: true }); },
    );
    return () => { disposed = true; };
  }, [isOpen, wikiEnabled]);

  useEffect(() => {
    if (!isOpen || !aiEnabled || !query) {
      setAi(null);
      return;
    }
    const scope = getWorkspaceContext();
    let disposed = false;
    const timer = window.setTimeout(() => {
      void AI.call<ConversationMatch[]>('conversations.search', { query }).then(
        (items) => { if (!disposed && scopeIsCurrent(scope)) setAi({ scope, query, items }); },
        () => { if (!disposed && scopeIsCurrent(scope)) setAi({ scope, query, items: [], failed: isTauri() }); },
      );
    }, 250);
    return () => { disposed = true; window.clearTimeout(timer); };
  }, [isOpen, aiEnabled, query]);

  const wikiResult = wikiEnabled && wiki && scopeIsCurrent(wiki.scope) ? wiki : null;
  const aiResult = aiEnabled && ai?.query === query && scopeIsCurrent(ai.scope) ? ai : null;
  const items = useMemo<CommandItem[]>(() => {
    if (!query) return [];
    const documents = wikiResult ? searchWiki(wikiResult.items, query).map(({ document, titleMatched, snippet }) => ({
      id: `wiki:${document.id}`,
      label: document.title || tr('wiki:wikiView.untitledPage', { lng: locale }),
      hint: tr('common:commandPalette.wikiResult', { lng: locale }),
      detail: titleMatched ? undefined : snippet,
      icon: BookOpen,
      onSelect: () => navigateReferenceUrl(wikiReferenceUrl(document)),
    })) : [];
    const conversations = aiResult?.items.map(({ conversation, snippet }) => ({
      id: `ai:${conversation.id}`,
      label: conversation.title || tr('ai:conversation.untitled', { lng: locale }),
      hint: tr('common:commandPalette.aiResult', { lng: locale }),
      detail: snippet,
      icon: defaultCommandIcons.ai,
      onSelect: () => navigateReferenceUrl(aiConversationReferenceUrl(conversation)),
    })) ?? [];
    return [...documents, ...conversations];
  }, [query, wikiResult, aiResult, locale]);

  return {
    items,
    loading: Boolean(query && ((wikiEnabled && !wikiResult) || (aiEnabled && !aiResult))),
    failed: Boolean(query && (wikiResult?.failed || aiResult?.failed)),
  };
}
