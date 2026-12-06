import {
  Brain,
  Code2,
  Download,
  MessageSquare,
  Moon,
  Plus,
  Search,
  SlidersHorizontal,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import type { Conversation } from '../types/chat';
import { BrandMark } from './BrandMark';

interface SidebarProps {
  conversations: Conversation[];
  activeId: string;
  activeTab: 'chat' | 'ide';
  isOpen: boolean;
  isDark: boolean;
  memoryCount: number;
  onCloseMobile: () => void;
  onSelectConversation: (id: string) => void;
  onSelectTab: (tab: 'chat' | 'ide') => void;
  onNewChat: () => void;
  onDeleteConversation: (id: string) => void;
  onExportActiveChat: () => void;
  onOpenSystemModal: () => void;
  onOpenMemoryModal: () => void;
  onToggleTheme: () => void;
}

export function Sidebar({
  conversations,
  activeId,
  activeTab,
  isOpen,
  isDark,
  memoryCount,
  onCloseMobile,
  onSelectConversation,
  onSelectTab,
  onNewChat,
  onDeleteConversation,
  onExportActiveChat,
  onOpenSystemModal,
  onOpenMemoryModal,
  onToggleTheme,
}: SidebarProps) {
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        c.messages.some((m) => m.text.toLowerCase().includes(q))
    );
  }, [conversations, query]);

  const formatDate = (ts: number) => {
    const d = new Date(ts);
    return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
  };

  return (
    <>
      {isOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/40 lg:hidden"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}

      <aside
        className={`fixed lg:static inset-y-0 left-0 z-40 w-[264px] shrink-0 flex flex-col border-r border-stone-200 dark:border-zinc-800 bg-[#F1F0EC] dark:bg-zinc-950 transition-transform duration-200 ${
          isOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="flex items-center justify-between px-4 h-14 border-b border-stone-200 dark:border-zinc-800">
          <div className="flex items-center gap-2.5 min-w-0">
            <BrandMark size="sm" />
            <span className="font-display text-base font-semibold tracking-tight text-stone-900 dark:text-zinc-100 whitespace-nowrap">
              Goffa 1.0
            </span>
          </div>
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close sidebar"
            className="lg:hidden p-1.5 rounded-md text-stone-500 hover:text-stone-900 dark:text-zinc-400 dark:hover:text-zinc-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3 space-y-2.5">
          <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-stone-200/70 dark:bg-zinc-900">
            <button
              type="button"
              onClick={() => {
                onSelectTab('chat');
                onCloseMobile();
              }}
              className={`flex items-center justify-center gap-1.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'chat'
                  ? 'bg-white dark:bg-zinc-800 text-stone-900 dark:text-zinc-100 shadow-xs'
                  : 'text-stone-600 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-zinc-100'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>Chat</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onSelectTab('ide');
                onCloseMobile();
              }}
              className={`flex items-center justify-center gap-1.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'ide'
                  ? 'bg-white dark:bg-zinc-800 text-stone-900 dark:text-zinc-100 shadow-xs'
                  : 'text-stone-600 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-zinc-100'
              }`}
            >
              <Code2 className="w-3.5 h-3.5" />
              <span>IDE</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              onNewChat();
              onSelectTab('chat');
              onCloseMobile();
            }}
            className="w-full flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-stone-900 hover:bg-stone-800 text-white dark:bg-teal-600 dark:hover:bg-teal-500 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
          >
            <Plus className="w-4 h-4" />
            <span>New Chat</span>
          </button>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-stone-400 dark:text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search chats..."
              aria-label="Search conversations"
              className="w-full pl-8 pr-3 py-2 text-xs rounded-lg border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-stone-900 dark:text-zinc-100 placeholder:text-stone-400 dark:placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-2.5 py-1 space-y-0.5">
          {filtered.length === 0 ? (
            <div className="px-3 py-6 text-center text-xs text-stone-500 dark:text-zinc-500">
              {query ? 'No matching conversations.' : 'Start a new chat to begin.'}
            </div>
          ) : (
            filtered.map((conv) => {
              const active = conv.id === activeId;
              return (
                <div
                  key={conv.id}
                  className={`group flex items-center justify-between gap-1.5 rounded-lg px-2.5 py-2 transition-colors ${
                    active
                      ? 'bg-white dark:bg-zinc-900 border border-stone-200 dark:border-zinc-800 text-stone-900 dark:text-zinc-100'
                      : 'text-stone-600 dark:text-zinc-400 hover:bg-stone-200/60 dark:hover:bg-zinc-900/60 border border-transparent'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      onSelectConversation(conv.id);
                      onSelectTab('chat');
                      onCloseMobile();
                    }}
                    className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer focus-visible:outline-none"
                  >
                    <MessageSquare className="w-3.5 h-3.5 shrink-0 opacity-60" />
                    <div className="min-w-0 flex-1">
                      <div className="text-[13px] font-medium truncate">{conv.title}</div>
                      <div className="text-[11px] text-stone-400 dark:text-zinc-500 tabular-nums">
                        {formatDate(conv.updatedAt)} · {conv.messages.length} msgs
                      </div>
                    </div>
                  </button>
                  {conversations.length > 1 && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteConversation(conv.id);
                      }}
                      aria-label={`Delete ${conv.title}`}
                      className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1 rounded text-stone-400 hover:text-red-600 dark:hover:text-red-400 transition-opacity cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>

        <div className="p-3 border-t border-stone-200 dark:border-zinc-800 space-y-1">
          <button
            type="button"
            onClick={() => {
              onExportActiveChat();
              onCloseMobile();
            }}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-stone-700 dark:text-zinc-300 hover:bg-stone-200/70 dark:hover:bg-zinc-900 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Download className="w-4 h-4 shrink-0" />
            <span>Export Chat</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onOpenMemoryModal();
              onCloseMobile();
            }}
            className="w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-stone-700 dark:text-zinc-300 hover:bg-stone-200/70 dark:hover:bg-zinc-900 transition-colors whitespace-nowrap cursor-pointer"
          >
            <span className="flex items-center gap-2.5">
              <Brain className="w-4 h-4 shrink-0" />
              <span>Memory</span>
            </span>
            <span className="text-[11px] text-stone-400 dark:text-zinc-500 tabular-nums">
              {memoryCount}
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              onOpenSystemModal();
              onCloseMobile();
            }}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-stone-700 dark:text-zinc-300 hover:bg-stone-200/70 dark:hover:bg-zinc-900 transition-colors whitespace-nowrap cursor-pointer"
          >
            <SlidersHorizontal className="w-4 h-4 shrink-0" />
            <span>System Message</span>
          </button>
          <button
            type="button"
            onClick={onToggleTheme}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-stone-700 dark:text-zinc-300 hover:bg-stone-200/70 dark:hover:bg-zinc-900 transition-colors whitespace-nowrap cursor-pointer"
          >
            {isDark ? <Sun className="w-4 h-4 shrink-0" /> : <Moon className="w-4 h-4 shrink-0" />}
            <span>{isDark ? 'Light Appearance' : 'Dark Appearance'}</span>
          </button>
        </div>
      </aside>
    </>
  );
}
