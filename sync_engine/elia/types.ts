// ELIA-compatible message format types (using chat/message schema)

export interface EliaChat {
  session_id: string;
  model?: string;
  title?: string;
  started_at: string;
  project_name?: string;
  active_file?: string;
  working_directory?: string;
  platform?: string;
}

export interface EliaMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: string;
  is_sidechain: boolean;
  tool_calls?: EliaToolCall[];
  tool_results?: EliaToolResult[];
  attachments?: EliaAttachment[];
  original_type: 'summary' | 'user' | 'assistant';
  original_id: string;
}

export interface EliaToolCall {
  id: string;
  name: string;
  parameters: Record<string, any>;
}

export interface EliaToolResult {
  tool_call_id: string;
  output?: string;
  output_mime_type?: string;
  error?: string;
  error_type?: string;
}

export interface EliaAttachment {
  type: string;
  text?: string;
  url?: string;
  mime_type?: string;
  title?: string;
  file_path?: string;
}

// Transformation result
export interface EliaTransformResult {
  chat: EliaChat;
  messages: EliaMessage[];
  errors: string[];
}