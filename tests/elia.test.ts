import { describe, it, expect } from 'vitest';
import { transformToElia } from '../sync_engine/elia/transform.js';

describe('ELIA Transformation', () => {
  const sampleMessages = [
    {
      id: 'summary-123',
      type: 'summary',
      timestamp: '2024-01-01T10:00:00Z',
      projectName: 'test-project',
      activeFile: 'test.ts',
      env: {
        workingDirectory: '/test',
        platform: 'linux'
      }
    },
    {
      id: 'user-123',
      type: 'user',
      timestamp: '2024-01-01T10:01:00Z',
      userText: 'Hello Claude',
      userAttachments: []
    },
    {
      id: 'assistant-123',
      type: 'assistant',
      timestamp: '2024-01-01T10:02:00Z',
      assistantText: 'Hello! How can I help?',
      toolUses: []
    },
    {
      id: 'tool-result-123',
      type: 'user',
      timestamp: '2024-01-01T10:03:00Z',
      toolUseResultId: 'read-456',
      toolUseResultName: 'Read',
      userText: 'file contents here'
    }
  ];

  it('should create conversation from summary message', () => {
    const result = transformToElia(sampleMessages, 'test-session', '/test/path');
    
    expect(result.conversation).toMatchObject({
      session_id: 'test-session',
      project_name: 'test-project',
      active_file: 'test.ts',
      working_directory: '/test',
      platform: 'linux'
    });
    expect(result.conversation.id).toBeDefined();
  });

  it('should transform user message correctly', () => {
    const result = transformToElia(sampleMessages, 'test-session', '/test/path');
    
    const userMessage = result.messages.find(m => m.original_id === 'user-123');
    expect(userMessage).toMatchObject({
      role: 'user',
      content: 'Hello Claude',
      original_type: 'user'
    });
  });

  it('should transform assistant message correctly', () => {
    const result = transformToElia(sampleMessages, 'test-session', '/test/path');
    
    const assistantMessage = result.messages.find(m => m.original_id === 'assistant-123');
    expect(assistantMessage).toMatchObject({
      role: 'assistant',
      content: 'Hello! How can I help?',
      original_type: 'assistant'
    });
  });

  it('should handle tool result masquerading as user message', () => {
    const result = transformToElia(sampleMessages, 'test-session', '/test/path');
    
    const toolResultMessage = result.messages.find(m => m.original_id === 'tool-result-123');
    expect(toolResultMessage).toMatchObject({
      role: 'assistant',
      content: 'Tool result from Read',
      original_type: 'user'
    });
    expect(toolResultMessage?.tool_results).toHaveLength(1);
    expect(toolResultMessage?.tool_results?.[0]).toMatchObject({
      tool_call_id: 'read-456',
      output: 'file contents here'
    });
  });

  it('should skip summary messages in final output', () => {
    const result = transformToElia(sampleMessages, 'test-session', '/test/path');
    
    const summaryMessage = result.messages.find(m => m.original_type === 'summary');
    expect(summaryMessage).toBeUndefined();
  });

  it('should count messages correctly', () => {
    const result = transformToElia(sampleMessages, 'test-session', '/test/path');
    
    expect(result.conversation.message_count).toBe(result.messages.length);
    expect(result.messages.length).toBe(3); // user + assistant + tool result (skip summary)
  });

  it('should handle empty message array', () => {
    const result = transformToElia([], 'test-session', '/test/path');
    
    expect(result.conversation.message_count).toBe(0);
    expect(result.messages).toHaveLength(0);
    expect(result.errors).toHaveLength(0);
  });

  it('should handle messages with tool calls', () => {
    const messagesWithTools = [
      {
        id: 'assistant-with-tools',
        type: 'assistant',
        timestamp: '2024-01-01T10:00:00Z',
        assistantText: 'I will read the file',
        toolUses: [
          {
            id: 'tool-call-1',
            toolName: 'Read',
            parameters: JSON.stringify({ file_path: '/test/file.ts' })
          }
        ]
      }
    ];

    const result = transformToElia(messagesWithTools, 'test-session', '/test/path');
    
    const message = result.messages[0];
    expect(message.tool_calls).toHaveLength(1);
    expect(message.tool_calls?.[0]).toMatchObject({
      id: 'tool-call-1',
      name: 'Read',
      parameters: { file_path: '/test/file.ts' }
    });
  });
});