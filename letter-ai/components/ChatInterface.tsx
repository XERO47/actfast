"use client";

import { useEffect, useRef, useState } from "react";
import { ChatMessage } from "@/lib/types/document";

interface ChatInterfaceProps {
    messages: ChatMessage[];
    onSendMessage: (message: string) => void;
    loading: boolean;
}

export default function ChatInterface({ messages, onSendMessage, loading }: ChatInterfaceProps) {
    const [input, setInput] = useState("");
    const messagesEndRef = useRef<HTMLDivElement>(null);

    const scrollToBottom = () => {
        messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    };

    useEffect(() => {
        scrollToBottom();
    }, [messages]);

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (!input.trim() || loading) return;
        onSendMessage(input.trim());
        setInput("");
    };

    return (
        <div className="flex flex-col h-full bg-[#0a0a0b]">
            {/* Messages */}
            <div className="flex-1 overflow-y-auto p-10 space-y-8 custom-scrollbar bg-[#0a0a0b]">
                {messages.length === 0 ? (
                    <div className="h-full flex items-center justify-center text-slate-500">
                        <div className="text-center space-y-6 max-w-[280px]">
                            <div className="w-20 h-20 mx-auto bg-[#161618] rounded-3xl flex items-center justify-center border border-white/5 shadow-2xl">
                                <svg className="w-10 h-10 text-slate-700" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
                                </svg>
                            </div>
                            <p className="text-slate-600 font-black text-[10px] uppercase tracking-[4px]">Commander Awaits</p>
                            <p className="text-slate-500 text-xs leading-relaxed font-medium">I am ready to refine your vision with surgical precision.</p>
                        </div>
                    </div>
                ) : (
                    messages.map((msg) => (
                        <div
                            key={msg.id}
                            className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'} animate-slide-in`}
                        >
                            <div className={`max-w-[85%] shadow-xl ${msg.role === 'user'
                                ? 'bg-gradient-to-tr from-violet-600 to-indigo-600 text-white rounded-[20px] rounded-tr-[4px] px-5 py-3.5'
                                : 'bg-[#1a1a1c] text-slate-200 border border-white/5 rounded-[20px] rounded-tl-[4px] px-5 py-3.5'
                                } relative group`}
                            >
                                <p className="text-[14px] font-medium leading-relaxed whitespace-pre-wrap">{msg.content}</p>
                                <div className="mt-1.5 flex items-center gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                                    <span className="text-[9px] font-black uppercase tracking-widest text-slate-600">
                                        {new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                    </span>
                                </div>
                            </div>
                        </div>
                    ))
                )}
                <div ref={messagesEndRef} />
            </div>

            {/* Input Area */}
            <div className="p-5 border-t border-white/5 bg-[#0a0a0b]">
                <form onSubmit={handleSubmit} className="relative group max-w-2xl mx-auto">
                    <div className="relative flex items-center bg-[#161618] rounded-[24px] p-1.5 pr-2 shadow-[0_0_20px_rgba(0,0,0,0.2)] border border-white/5 transition-all group">
                        <input
                            type="text"
                            value={input}
                            onChange={(e) => setInput(e.target.value)}
                            placeholder="Command the engine..."
                            className="flex-1 bg-transparent border-none text-white placeholder:text-slate-700 py-2.5 px-5 focus:ring-0 font-medium text-sm"
                            disabled={loading}
                        />

                        <div className="flex items-center gap-2">
                            <button
                                type="submit"
                                disabled={!input.trim() || loading}
                                className="w-9 h-9 rounded-full bg-white text-black flex items-center justify-center hover:scale-105 transition-all shadow-lg active:scale-95 disabled:opacity-10"
                            >
                                {loading ? (
                                    <div className="w-4 h-4 border-2 border-black/20 border-t-black rounded-full animate-spin" />
                                ) : (
                                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 10l7-7m0 0l7 7m-7-7v18" />
                                    </svg>
                                )}
                            </button>
                        </div>
                    </div>
                </form>
            </div>
        </div>
    );
}
