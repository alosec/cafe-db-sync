import { EliaChat, EliaMessage, EliaTransformResult, EliaToolCall, EliaToolResult, EliaAttachment } from './types.js';
import { v4 as uuidv4 } from 'uuid';

// Transform Claude Code messages to ELIA format
export function transformToElia(messages: any[], sessionId: string, sessionPath: string): EliaTransformResult {
  const errors: string[] = [];
  
  // Find summary message for chat metadata
  const summaryMessage = messages.find(m => m.type === 'summary');
  
  // Find first assistant message to extract model info
  const firstAssistantMessage = messages.find(m => m.type === 'assistant' && m.assistantModel);
  
  // Generate title from session path or first user message
  let title = sessionPath ? sessionPath.split('/').pop()?.replace('.jsonl', '') : undefined;
  if (!title) {
    const firstUserMessage = messages.find(m => m.type === 'user');
    if (firstUserMessage?.content) {
      title = firstUserMessage.content.substring(0, 50) + (firstUserMessage.content.length > 50 ? '...' : '');
    }
  }
  
  const chat: EliaChat = {
    session_id: sessionId,
    model: firstAssistantMessage?.assistantModel || 'unknown',
    title: title || 'Untitled Chat',
    started_at: summaryMessage?.timestamp || new Date().toISOString(),
    project_name: summaryMessage?.projectName,
    active_file: summaryMessage?.activeFile,
    working_directory: summaryMessage?.env?.workingDirectory,
    platform: summaryMessage?.env?.platform
  };
  
  const eliaMessages: EliaMessage[] = [];
  
  for (const msg of messages) {
    try {
      const eliaMessage = transformMessage(msg);
      if (eliaMessage) {
        eliaMessages.push(eliaMessage);
      }
    } catch (error) {
      errors.push(`Failed to transform message ${msg.id}: ${error}`);
    }
  }
  
  return { chat, messages: eliaMessages, errors };
}

function transformMessage(msg: any): EliaMessage | null {
  // Skip summary messages (already used for conversation metadata)
  if (msg.type === 'summary') {
    return null;
  }
  
  const baseMessage = {
    timestamp: msg.timestamp,
    is_sidechain: msg.isSidechain || false,
    original_type: msg.type,
    original_id: msg.id
  };
  
  if (msg.type === 'user') {
    return transformUserMessage(msg, baseMessage);
  } else if (msg.type === 'assistant') {
    return transformAssistantMessage(msg, baseMessage);
  }
  
  return null;
}

function transformUserMessage(msg: any, base: any): EliaMessage {
  // Handle tool result masquerading
  if (msg.toolUseResultId && msg.toolUseResultName) {
    // This is actually a tool result masquerading as user message
    const toolResult: EliaToolResult = {
      tool_call_id: msg.toolUseResultId,
      output: msg.userText,
      output_mime_type: 'text/plain'
    };
    
    return {
      ...base,
      role: 'assistant',
      content: `Tool result from ${msg.toolUseResultName}`,
      tool_results: [toolResult]
    };
  }
  
  // Regular user message
  const attachments: EliaAttachment[] = [];
  if (msg.userAttachments && Array.isArray(msg.userAttachments)) {
    attachments.push(...msg.userAttachments.map(transformAttachment));
  }
  
  return {
    ...base,
    role: 'user',
    content: msg.userText || '',
    attachments: attachments.length > 0 ? attachments : undefined
  };
}

function transformAssistantMessage(msg: any, base: any): EliaMessage {
  const toolCalls: EliaToolCall[] = [];
  
  // Extract tool uses
  if (msg.toolUses && Array.isArray(msg.toolUses)) {
    toolCalls.push(...msg.toolUses.map((tool: any) => ({
      id: tool.id,
      name: tool.toolName,
      parameters: tool.parameters ? JSON.parse(tool.parameters) : {}
    })));
  }
  
  return {
    ...base,
    role: 'assistant',
    content: msg.assistantText || '',
    tool_calls: toolCalls.length > 0 ? toolCalls : undefined
  };
}

function transformAttachment(att: any): EliaAttachment {
  return {
    type: att.type,
    text: att.text,
    url: att.url,
    mime_type: att.mimeType,
    title: att.title,
    file_path: att.filePath
  };
}