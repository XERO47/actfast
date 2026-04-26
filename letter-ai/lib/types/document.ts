export type ChatMessage = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: Date;
};

export type UploadedImage = {
  id: string;
  name: string;
  path: string;
  url: string;
  file?: File;
  syncing?: boolean;
};

export type DocumentSession = {
  prompt: string;
  latex: string;
  pdfUrl: string | null;
  images: UploadedImage[];
  chatHistory: ChatMessage[];
};

export type GenerationPhase = 'initial' | 'chat';
