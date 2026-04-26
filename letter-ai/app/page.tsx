"use client";

import { useState } from "react";
import ImageUpload from "@/components/ImageUpload";
import ChatInterface from "@/components/ChatInterface";
import { UploadedImage, ChatMessage, GenerationPhase } from "@/lib/types/document";

export default function HomePage() {
  // Phase management
  const [phase, setPhase] = useState<GenerationPhase>("initial");

  // Initial generation state
  const [prompt, setPrompt] = useState("");
  const [images, setImages] = useState<UploadedImage[]>([]);

  // Document state
  const [generatedLatex, setGeneratedLatex] = useState("");
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [targetPage, setTargetPage] = useState<number>(1);
  const [refreshTimestamp, setRefreshTimestamp] = useState<number>(Date.now());
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [referenceDocument, setReferenceDocument] = useState<UploadedImage | null>(null);

  // Chat state
  const [chatHistory, setChatHistory] = useState<ChatMessage[]>([]);

  // Loading states
  const [loading, setLoading] = useState(false);
  const [compilationStatus, setCompilationStatus] = useState<string>('');
  const [error, setError] = useState<string | null>(null);

  // Image upload handler
  const handleImageUpload = async (files: FileList) => {
    const filesArray = Array.from(files);

    // Process each file
    for (const file of filesArray) {
      if (!file.type.startsWith('image/')) {
        setError(`"${file.name}" is not an image (PNG, JPG, JPEG only).`);
        continue;
      }

      // Optimistic ID for instant feedback
      const tempId = `temp-${Date.now()}-${Math.random()}`;
      const localUrl = URL.createObjectURL(file);

      const optimisticImage: UploadedImage & { syncing?: boolean } = {
        id: tempId,
        name: file.name,
        path: '', // Not known yet
        url: localUrl,
        file,
        syncing: true
      };

      setImages(prev => [...prev, optimisticImage]);
      setError(null);

      try {
        const formData = new FormData();
        formData.append('file', file);

        const res = await fetch('/api/upload-image', {
          method: 'POST',
          body: formData,
        });

        if (!res.ok) throw new Error(`Upload failed for ${file.name}`);

        const data = await res.json();

        // Update with server data
        setImages(prev => prev.map(img =>
          img.id === tempId ? {
            ...img,
            id: data.image_id,
            path: data.image_path,
            syncing: false
          } : img
        ));

      } catch (err: any) {
        setError(err.message || 'Failed to upload image');
        // Remove the failed optimistic image after a delay
        setTimeout(() => {
          setImages(prev => prev.filter(img => img.id !== tempId));
        }, 1500);
      }
    }
  };

  // Remove image handler
  const removeImage = (id: string) => {
    setImages(prev => prev.filter(img => img.id !== id));
  };

  // Reference upload handler (Clone Mode)
  const handleReferenceUpload = async (file: File) => {
    // ALLOW IMAGES & PDF
    const allowedTypes = ['image/png', 'image/jpeg', 'image/jpg', 'application/pdf'];
    if (!allowedTypes.includes(file.type)) {
      setError('Please upload an image (PNG, JPG) or PDF for cloning.');
      return;
    }

    try {
      setLoading(true);
      setCompilationStatus('🧬 Analyzing reference...');
      setError(null);

      const formData = new FormData();
      formData.append('file', file);

      const res = await fetch('/api/upload-image', {
        method: 'POST',
        body: formData,
      });

      if (!res.ok) throw new Error('Reference upload failed');

      const data = await res.json();

      const newRef: UploadedImage = {
        id: data.image_id,
        name: file.name,
        path: data.image_path,
        url: URL.createObjectURL(file),
        file,
      };

      setReferenceDocument(newRef);
      setError(null);
    } catch (err: any) {
      setError(err.message || 'Failed to upload reference');
    } finally {
      setLoading(false);
      setCompilationStatus('');
    }
  };

  // Generate initial document
  const generateDocument = async () => {
    if (!prompt.trim()) return;

    try {
      setLoading(true);
      setError(null);
      setCompilationStatus('🤖 Brainstorming layout...');

      // INSTANT TRANSITION
      setPhase("chat");
      setChatHistory([{
        id: Date.now().toString(),
        role: 'assistant',
        content: 'I\'m starting work on your document now. You\'ll see the preview update shortly!',
        timestamp: new Date(),
      }]);

      // Build prompt with image references
      let fullPrompt = prompt;
      if (images.length > 0) {
        fullPrompt += `\n\nInclude ${images.length} image(s) in the document using the uploaded images.`;
      }

      // Generate LaTeX
      const latexRes = await fetch("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: fullPrompt,
          image_paths: images.map(img => img.path),
          reference_path: referenceDocument?.path || null
        }),
      });

      if (!latexRes.ok) throw new Error("Failed to generate LaTeX");

      const { latex, session_id } = await latexRes.json();
      setGeneratedLatex(latex);
      setSessionId(session_id);

      setCompilationStatus('✍️ Writing content...');

      // Compile to PDF
      await compilePDF(latex);

      // Final success message
      setChatHistory(prev => [...prev, {
        id: (Date.now() + 1).toString(),
        role: 'assistant',
        content: 'Your document is ready! How does it look?',
        timestamp: new Date(),
      }]);

    } catch (err: any) {
      setError(err.message || "Something went wrong");
      setPhase("initial");
      console.error(err);
    } finally {
      setLoading(false);
      setCompilationStatus('');
    }
  };

  // Compile LaTeX to PDF
  const compilePDF = async (latex: string, page: number = 1) => {
    const compileRes = await fetch("/api/compile", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        latex,
        image_paths: images.map(img => img.path)
      }),
    });

    if (!compileRes.ok) throw new Error("Failed to compile PDF");

    const { pdfPath } = await compileRes.json();

    // Store clean path and update navigation metadata separately
    setPdfUrl(pdfPath);
    setTargetPage(page);
    setRefreshTimestamp(Date.now());
  };

  // Handle chat message
  const handleChatMessage = async (message: string) => {
    // Add user message
    const userMessage: ChatMessage = {
      id: Date.now().toString(),
      role: 'user',
      content: message,
      timestamp: new Date(),
    };
    setChatHistory(prev => [...prev, userMessage]);

    try {
      setLoading(true);
      setCompilationStatus('🤖 Analyzing request...');

      // Call modify API
      const modifyRes = await fetch("/api/modify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          session_id: sessionId,
          latex: generatedLatex,
          modification: message,
          image_paths: images.map(img => img.path),
          reference_path: referenceDocument?.path || null
        }),
      });

      if (!modifyRes.ok) throw new Error("Failed to modify document");

      setCompilationStatus('⚡ Applying changes...');

      const { latex: newLatex, changed_page } = await modifyRes.json();
      setGeneratedLatex(newLatex);

      setCompilationStatus('📄 Finalizing PDF...');

      // Recompile PDF and jump to changed page
      await compilePDF(newLatex, changed_page || 1);

      // Add assistant response
      const assistantMessage: ChatMessage = {
        id: (Date.now() + 1).toString(),
        role: 'assistant',
        content: 'I\'ve updated your PDF with the requested changes!',
        timestamp: new Date(),
      };
      setChatHistory(prev => [...prev, assistantMessage]);

    } catch (err: any) {
      const errorMessage: ChatMessage = {
        id: (Date.now() + 1).toString(),
        role: 'assistant',
        content: `Sorry, I encountered an error: ${err.message}`,
        timestamp: new Date(),
      };
      setChatHistory(prev => [...prev, errorMessage]);
    } finally {
      setLoading(false);
      setCompilationStatus('');
    }
  };

  // Start over
  const startOver = () => {
    setPhase("initial");
    setPrompt("");
    setImages([]);
    setGeneratedLatex("");
    setPdfUrl(null);
    setSessionId(null);
    setChatHistory([]);
    setError(null);
    setReferenceDocument(null);
  };

  return (
    <div className="h-screen flex flex-col bg-[#0a0a0b] text-white selection:bg-violet-500/30 overflow-hidden">
      {/* 1. NAVIGATION BAR */}
      <nav className="h-14 border-b border-white/5 bg-[#0a0a0b]/80 backdrop-blur-md flex items-center justify-between px-6 z-50 shrink-0">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 bg-gradient-to-tr from-violet-600 to-cyan-600 rounded-lg flex items-center justify-center text-white shadow-lg shadow-violet-900/20">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M13 10V3L4 14h7v7l9-11h-7z" />
            </svg>
          </div>
          <span className="font-bold tracking-tight text-lg italic text-white">ActFAST</span>
        </div>

        {phase === "chat" && (
          <div className="flex items-center gap-4">
            {compilationStatus && (
              <div className="hidden md:flex items-center gap-2 px-3 py-1 bg-white/5 rounded-full border border-white/10">
                <div className="w-2 h-2 bg-cyan-400 rounded-full animate-pulse shadow-sm shadow-cyan-400" />
                <span className="text-[10px] font-bold text-slate-300 uppercase tracking-tight">{compilationStatus}</span>
              </div>
            )}
            <button
              onClick={startOver}
              className="text-xs font-bold text-slate-400 hover:text-white transition-colors uppercase tracking-widest px-4 py-2 border border-white/10 rounded-lg hover:border-white/20"
            >
              New Project
            </button>
          </div>
        )}
      </nav>

      {/* 2. MAIN CONTENT AREA */}
      <main className="flex-1 flex overflow-hidden relative">
        {phase === "initial" ? (
          /* --- INITIAL PHASE: INSPIRE --- */
          <div className="flex-1 overflow-y-auto custom-scrollbar bg-[#0a0a0b] bg-[radial-gradient(#161618_1px,transparent_1px)] [background-size:24px_24px]">
            <div className="min-h-full flex flex-col items-center justify-center p-8 animate-fade-in">
              <div className="max-w-4xl w-full space-y-16 py-12">
                <div className="text-center space-y-6">
                  <h2 className="text-6xl font-black tracking-tighter text-white leading-[1.05]">
                    Crafting <br />
                    <span className="text-transparent bg-clip-text bg-gradient-to-r from-violet-400 to-cyan-400 uppercase italic">Digital Eminence</span>
                  </h2>
                  <p className="text-slate-500 font-medium text-xl max-w-xl mx-auto">Elevate your documents with AI-precision and premium aesthetics.</p>
                </div>

                {/* NEBULA ERROR BAR */}
                {error && (
                  <div className="w-full max-w-2xl mx-auto animate-slide-up">
                    <div className="bg-red-500/10 border border-red-500/20 text-red-400 px-6 py-3 rounded-2xl flex items-center gap-3 backdrop-blur-md shadow-lg shadow-red-900/10 text-sm font-medium">
                      <svg className="w-5 h-5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                      </svg>
                      {error}
                      <button onClick={() => setError(null)} className="ml-auto hover:text-white transition-colors">
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M6 18L18 6M6 6l12 12" />
                        </svg>
                      </button>
                    </div>
                  </div>
                )}

                <div className="w-full max-w-3xl mx-auto space-y-8">
                  {/* ASSET & REFERENCE PREVIEWS - INSPIRE PHASE */}
                  <div className="space-y-4">
                    {referenceDocument && (
                      <div className="flex flex-col gap-2 animate-slide-up">
                        <span className="text-[9px] font-black uppercase tracking-[2px] text-violet-400 px-1">Cloning Reference</span>
                        <div className="group relative w-24 h-32 rounded-xl border-2 border-dashed border-violet-500/30 bg-violet-500/5 overflow-hidden flex-shrink-0 shadow-xl transition-all hover:border-violet-500/50">
                          {referenceDocument.name.endsWith('.pdf') ? (
                            <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 text-violet-400">
                              <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z" />
                              </svg>
                              <span className="text-[7px] font-bold uppercase text-center px-2 truncate w-full">{referenceDocument.name}</span>
                            </div>
                          ) : (
                            <img src={referenceDocument.url} className="w-full h-full object-cover opacity-80 group-hover:opacity-100 transition-opacity" alt="reference" />
                          )}
                          <button
                            onClick={() => setReferenceDocument(null)}
                            className="absolute inset-0 bg-red-600/90 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white transition-opacity"
                          >
                            <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M6 18L18 6M6 6l12 12" />
                            </svg>
                          </button>
                        </div>
                      </div>
                    )}

                    {images.length > 0 && (
                      <div className="flex flex-col gap-2 animate-slide-up">
                        <span className="text-[9px] font-black uppercase tracking-[2px] text-slate-500 px-1">Project Assets</span>
                        <div className="flex gap-4 overflow-x-auto custom-scrollbar pb-2 px-1">
                          {images.map(img => (
                            <div key={img.id} className="group relative w-14 h-14 rounded-xl border border-white/10 bg-[#161618] overflow-hidden flex-shrink-0 shadow-xl transition-all hover:border-red-500/50 hover:scale-105">
                              <img src={img.url} className={`w-full h-full object-cover transition-opacity ${img.syncing ? 'opacity-30 grayscale' : 'opacity-80 group-hover:opacity-100'}`} alt="asset" />

                              {img.syncing && (
                                <div className="absolute inset-0 flex items-center justify-center">
                                  <div className="w-4 h-4 border border-white/10 border-t-violet-500 rounded-full animate-spin" />
                                </div>
                              )}

                              <button
                                onClick={() => removeImage(img.id)}
                                className={`absolute inset-0 bg-red-600/90 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white transition-opacity ${img.syncing ? 'pointer-events-none' : ''}`}
                              >
                                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M6 18L18 6M6 6l12 12" />
                                </svg>
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* COPILOT STYLE INPUT BAR - REFINED */}
                  <div className={`relative flex items-center bg-[#161618] rounded-[32px] p-2 pr-3 shadow-[0_0_40px_rgba(0,0,0,0.5)] border transition-all group ${referenceDocument ? 'border-violet-500/30' : 'border-white/5'}`}>
                    {/* Attach & Clone Buttons */}
                    <div className="flex items-center">
                      <label className="cursor-pointer p-4 hover:bg-white/5 rounded-full transition-colors text-slate-500 shrink-0 group-focus-within:text-violet-400" title="Add Assets">
                        <input
                          type="file"
                          className="hidden"
                          multiple
                          accept="image/*"
                          onChange={(e) => e.target.files && handleImageUpload(e.target.files)}
                        />
                        <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M12 4v16m8-8H4" />
                        </svg>
                      </label>

                      <label className="cursor-pointer p-4 hover:bg-violet-500/10 rounded-full transition-colors text-slate-500 shrink-0 hover:text-violet-400 border-l border-white/5 ml-1" title="Clone Reference Document">
                        <input
                          type="file"
                          className="hidden"
                          accept="image/*,application/pdf"
                          onChange={(e) => e.target.files?.[0] && handleReferenceUpload(e.target.files[0])}
                        />
                        <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M8 7v8a2 2 0 002 2h6M8 7V5a2 2 0 012-2h4.586a1 1 0 01.707.293l4.414 4.414a1 1 0 01.293.707V15a2 2 0 01-2 2h-2M8 7H6a2 2 0 00-2 2v10a2 2 0 002 2h8a2 2 0 002-2v-2" />
                        </svg>
                      </label>
                    </div>

                    {/* Text Area */}
                    <textarea
                      className="flex-1 bg-transparent border-none text-white placeholder:text-slate-600 py-4 px-2 focus:ring-0 resize-none text-lg font-medium leading-relaxed custom-scrollbar max-h-32"
                      rows={1}
                      value={prompt}
                      onChange={(e) => setPrompt(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          generateDocument();
                        }
                      }}
                      placeholder="Ask the engine..."
                    />

                    {/* Submit Button */}
                    <button
                      onClick={generateDocument}
                      disabled={loading || !prompt.trim()}
                      className="w-12 h-12 rounded-full bg-white text-black flex items-center justify-center hover:scale-105 transition-all shadow-[0_0_20px_rgba(255,255,255,0.1)] active:scale-90 disabled:opacity-10 disabled:grayscale"
                    >
                      {loading ? (
                        <div className="w-5 h-5 border-2 border-black/20 border-t-black rounded-full animate-spin" />
                      ) : (
                        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 10l7-7m0 0l7 7m-7-7v18" />
                        </svg>
                      )}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                  {[
                    { title: "Pro Resume", desc: "Minimalist, sleek, effective.", color: "from-violet-500/20", prompt: "Create a modern one-page resume for a Lead Designer with 8 years of experience." },
                    { title: "Biz Proposal", desc: "Persuasive and data-rich.", color: "from-cyan-500/20", prompt: "Write a 3-page business proposal for a solar energy startup seeking $500k in seed funding." },
                    { title: "Design Portfolio", desc: "Visual-first storytelling.", color: "from-indigo-500/20", prompt: "Generate a visual portfolio layout for an architect." }
                  ].map((preset, i) => (
                    <button
                      key={i}
                      onClick={() => setPrompt(preset.prompt)}
                      className={`relative overflow-hidden p-8 rounded-3xl text-left bg-[#161618] border border-white/5 transition-all hover:-translate-y-2 hover:border-white/10 group`}
                    >
                      <div className={`absolute inset-0 bg-gradient-to-br ${preset.color} to-transparent opacity-0 group-hover:opacity-100 transition-opacity`} />
                      <div className="relative z-10">
                        <h3 className="font-bold text-xl mb-2 text-white">{preset.title}</h3>
                        <p className="text-sm text-slate-500 font-medium leading-relaxed">{preset.desc}</p>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        ) : (
          /* --- EDIT PHASE: WORKSPACE --- */
          <div className="flex-1 flex overflow-hidden animate-fade-in bg-[#0a0a0b]">
            {/* LEFT PANEL: COMMAND CENTER */}
            <div className="w-[460px] flex flex-col bg-[#0a0a0b] border-r border-white/5 relative z-10 overflow-hidden shadow-2xl shrink-0">
              <div className="p-4 border-b border-white/5 bg-[#161618] flex items-center justify-between">
                <h3 className="text-[10px] font-black uppercase tracking-[2px] text-slate-500 flex items-center gap-2">
                  <div className="w-1.5 h-1.5 bg-violet-500 rounded-full shadow-[0_0_8px_rgba(139,92,246,0.5)]" />
                  AI Commander
                </h3>
                <div className="flex items-center gap-2">
                  <label className="cursor-pointer p-1.5 hover:bg-white/5 rounded-md transition-colors text-slate-500" title="Upload additional images">
                    <input
                      type="file"
                      className="hidden"
                      accept="image/*"
                      onChange={(e) => e.target.files && handleImageUpload(e.target.files)}
                    />
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M12 4v16m8-8H4" />
                    </svg>
                  </label>
                  {images.length > 0 && <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">{images.length} Assets</span>}
                </div>
              </div>

              <div className="flex-1 overflow-hidden bg-[#0a0a0b]">
                <ChatInterface
                  messages={chatHistory}
                  onSendMessage={handleChatMessage}
                  loading={loading}
                />
              </div>

              {/* ASSET DRAWER - EDIT PHASE */}
              <div className="h-24 bg-[#161618]/90 backdrop-blur-md border-t border-white/5 p-2.5 flex flex-col gap-2 overflow-hidden shrink-0">
                <div className="flex items-center justify-between px-1">
                  <span className="text-[7px] font-black uppercase tracking-[2px] text-slate-500">Project Assets</span>
                  {referenceDocument && <span className="text-[7px] font-black uppercase tracking-[1px] text-violet-400 animate-pulse">Clone Active</span>}
                </div>
                <div className="flex items-center gap-2.5 overflow-x-auto custom-scrollbar pb-1 px-1">
                  {/* Reference First */}
                  {referenceDocument && (
                    <div className="group relative w-10 h-10 rounded-md border border-violet-500/40 bg-violet-500/10 overflow-hidden shrink-0 shadow-lg transition-all hover:border-violet-400">
                      {referenceDocument.name.endsWith('.pdf') ? (
                        <div className="w-full h-full flex items-center justify-center text-violet-400">
                          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z" />
                          </svg>
                        </div>
                      ) : (
                        <img src={referenceDocument.url} className="w-full h-full object-cover opacity-80" alt="Ref" />
                      )}
                      <div className="absolute inset-0 flex items-center justify-center bg-violet-900/40 pointer-events-none">
                        <span className="text-[6px] font-black uppercase tracking-tighter text-white">REF</span>
                      </div>
                    </div>
                  )}

                  {images.map(img => (
                    <div key={img.id} className="group relative w-10 h-10 rounded-md border border-white/10 bg-[#0a0a0b] overflow-hidden shrink-0 shadow-lg transition-all hover:border-violet-500/50 hover:scale-105">
                      <img src={img.url} className={`w-full h-full object-cover transition-opacity ${img.syncing ? 'opacity-30 grayscale' : 'opacity-80 group-hover:opacity-100'}`} alt="Asset" />

                      {img.syncing && (
                        <div className="absolute inset-0 flex items-center justify-center">
                          <div className="w-3 h-3 border border-white/10 border-t-violet-500 rounded-full animate-spin" />
                        </div>
                      )}

                      <button
                        onClick={() => removeImage(img.id)}
                        className={`absolute inset-0 bg-red-600/90 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white transition-opacity ${img.syncing ? 'pointer-events-none' : ''}`}
                      >
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M6 18L18 6M6 6l12 12" />
                        </svg>
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* RIGHT PANEL: FULL BLEED CANVAS */}
            <div className="flex-1 bg-[#111112] flex flex-col relative overflow-hidden group">
              {/* Floating Action Bar */}
              <div className="absolute top-10 left-1/2 -translate-x-1/2 floating-bar px-6 py-2.5 flex items-center gap-6 z-40 animate-slide-up opacity-0 group-hover:opacity-100 group-hover:top-8 transition-all pointer-events-auto">
                <div className="flex items-center gap-2 border-r border-white/10 pr-6">
                  <div className="w-2 h-2 bg-cyan-400 rounded-full shadow-[0_0_8px_rgba(34,211,238,0.6)] animate-pulse" />
                  <span className="text-[10px] font-black uppercase tracking-[2px] text-slate-400">Live Render</span>
                </div>
                {pdfUrl && (
                  <a
                    href={`/api/pdf?path=${encodeURIComponent(pdfUrl)}`}
                    download="document.pdf"
                    className="flex items-center gap-2 bg-white text-black hover:bg-slate-200 px-5 py-2 rounded-full text-[10px] font-black uppercase tracking-[2px] transition-all shadow-lg active:scale-95"
                  >
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                    </svg>
                    Download PDF
                  </a>
                )}
              </div>

              {/* PDF Viewer */}
              <div className="flex-1 w-full relative bg-[#111112]">
                {pdfUrl ? (
                  <object
                    data={`/api/pdf?path=${encodeURIComponent(pdfUrl)}&t=${refreshTimestamp}#page=${targetPage}&toolbar=0&navpanes=0&scrollbar=1`}
                    type="application/pdf"
                    className="w-full h-full border-none"
                  >
                    <embed
                      src={`/api/pdf?path=${encodeURIComponent(pdfUrl)}&t=${refreshTimestamp}#page=${targetPage}&toolbar=0&navpanes=0&scrollbar=1`}
                      type="application/pdf"
                      className="w-full h-full border-none"
                    />
                  </object>
                ) : (
                  <div className="h-full flex flex-col items-center justify-center text-slate-600 gap-6 bg-[#0a0a0b]">
                    <div className="relative w-16 h-16">
                      <div className="absolute inset-0 border-4 border-violet-500/20 rounded-full" />
                      <div className="absolute inset-0 border-4 border-t-violet-500 rounded-full animate-spin" />
                    </div>
                    <span className="text-[10px] font-black uppercase tracking-[3px] text-slate-500">Synthesizing...</span>
                  </div>
                )}

                {/* HUD Loading Overlay */}
                {loading && (
                  <div className="absolute inset-0 bg-[#0a0a0b]/40 backdrop-blur-[4px] flex items-center justify-center z-50 animate-fade-in">
                    <div className="bg-[#161618] text-white px-10 py-6 rounded-[32px] shadow-[0_0_50px_rgba(0,0,0,0.5)] flex items-center gap-6 border border-white/10 animate-slide-up">
                      <div className="w-6 h-6 border-2 border-white/10 border-t-violet-500 rounded-full animate-spin" />
                      <div className="flex flex-col">
                        <span className="text-[10px] font-black uppercase tracking-[3px] text-violet-400">ActFAST Neural Engine</span>
                        <span className="text-base font-bold tracking-tight text-white">{compilationStatus || "Thinking..."}</span>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
