import { useEffect, useRef, useState } from 'react';
import { Send, X } from 'lucide-react';
import type { ChatMessage } from '@shared/types';

interface ChatDrawerProps {
  messages: ChatMessage[];
  mySeat: number;
  onSend: (text: string) => void;
  onClose: () => void;
}

const QUICK_MSGS = ['Hadi bakalım!', 'İyi oyunlar', 'Güzel el', 'Okey geldi!', 'Eyvah yandık'];

export function ChatDrawer({ messages, mySeat, onSend, onClose }: ChatDrawerProps) {
  const [text, setText] = useState('');
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const submit = (val: string) => {
    const clean = val.trim();
    if (!clean) return;
    onSend(clean);
    setText('');
  };

  return (
    <div className="fixed right-3 bottom-3 top-16 z-40 w-[300px] max-w-[calc(100vw-24px)] rounded-2xl bg-[#0c1d16]/95 border border-emerald-500/30 shadow-2xl backdrop-blur-md flex flex-col overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3 border-b border-white/10 bg-black/25">
        <span className="font-display text-sm font-bold text-emerald-200">Masa Sohbeti</span>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded-lg hover:bg-white/10 text-stone-300 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto slim-scroll p-3 space-y-2">
        {messages.length === 0 ? (
          <div className="text-center text-xs text-stone-400 py-8">Henüz mesaj yok. Selam ver!</div>
        ) : (
          messages.map((m) =>
            m.isSystem ? (
              <div key={m.id} className="text-center text-[11px] text-amber-200/80 bg-amber-500/10 rounded-lg px-2 py-1">
                {m.text}
              </div>
            ) : (
              <div
                key={m.id}
                className={`flex flex-col ${m.seat === mySeat ? 'items-end' : 'items-start'}`}
              >
                <span className="text-[10px] text-stone-400 mb-0.5 px-1">{m.senderName}</span>
                <div
                  className={`px-3 py-1.5 rounded-2xl text-xs max-w-[85%] break-words ${
                    m.seat === mySeat
                      ? 'bg-emerald-600 text-white rounded-br-sm'
                      : 'bg-white/10 text-stone-100 rounded-bl-sm'
                  }`}
                >
                  {m.text}
                </div>
              </div>
            )
          )
        )}
        <div ref={endRef} />
      </div>

      {/* Quick chips */}
      <div className="px-2.5 py-1.5 flex gap-1 overflow-x-auto slim-scroll border-t border-white/5">
        {QUICK_MSGS.map((q) => (
          <button
            key={q}
            type="button"
            onClick={() => submit(q)}
            className="px-2 py-1 rounded-full bg-white/5 hover:bg-white/15 text-[10px] text-emerald-200 whitespace-nowrap cursor-pointer transition"
          >
            {q}
          </button>
        ))}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit(text);
        }}
        className="p-2.5 border-t border-white/10 flex gap-1.5 bg-black/25"
      >
        <input
          type="text"
          maxLength={240}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Mesaj yaz..."
          className="flex-1 px-3 py-2 rounded-xl bg-white/10 text-white text-xs placeholder-stone-400 focus:outline-none focus:ring-1 focus:ring-amber-400"
        />
        <button
          type="submit"
          className="p-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-stone-950 cursor-pointer transition"
        >
          <Send className="w-3.5 h-3.5" />
        </button>
      </form>
    </div>
  );
}
