import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { EliaPipeline } from '../sync_engine/elia/pipeline.js';
import { initializeDatabase, getDatabase } from '../sync_engine/execute/schema.js';
import { initializeEliaDatabase, getEliaDatabase } from '../sync_engine/elia/schema.js';
import { TransactionLogger } from '../sync_engine/execute/transaction_log.js';
import { existsSync, rmSync, mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';

describe('ELIA Pipeline', () => {
  let testDir: string;
  let ccDbPath: string;
  let eliaDbPath: string;
  let logPath: string;
  let pipeline: EliaPipeline;
  
  beforeEach(() => {
    // Create unique test directory
    testDir = join(tmpdir(), `elia-pipeline-test-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`);
    mkdirSync(testDir, { recursive: true });
    
    ccDbPath = join(testDir, 'claude_code.db');
    eliaDbPath = join(testDir, 'elia_chat.db');
    logPath = join(testDir, 'db_changes.jsonl');
    
    // Mock environment to use test paths
    process.env.NODE_ENV = 'test';
    vi.doMock('../sync_engine/execute/schema.js', async () => {
      const original = await vi.importActual('../sync_engine/execute/schema.js');
      return {
        ...original,
        DB_PATH: ccDbPath
      };
    });
    
    vi.doMock('../sync_engine/elia/schema.js', async () => {
      const original = await vi.importActual('../sync_engine/elia/schema.js');
      return {
        ...original,
        ELIA_DB_PATH: eliaDbPath
      };
    });
    
    // Initialize empty log file
    writeFileSync(logPath, '');
    
    pipeline = new EliaPipeline();
  });
  
  afterEach(async () => {
    if (pipeline.isRunning()) {
      pipeline.stop();
    }
    
    // Clean up test directory
    if (existsSync(testDir)) {
      rmSync(testDir, { recursive: true, force: true });
    }
    
    delete process.env.NODE_ENV;
    vi.clearAllMocks();
  });
  
  it('should initialize correctly', () => {
    expect(pipeline.isRunning()).toBe(false);
  });
  
  it('should start and stop pipeline', async () => {
    await pipeline.start();
    expect(pipeline.isRunning()).toBe(true);
    
    pipeline.stop();
    expect(pipeline.isRunning()).toBe(false);
  });
  
  it('should process session when batch operation is detected', async () => {
    // Setup test data in Claude Code database
    const ccDb = initializeDatabase();
    
    // Insert test session
    ccDb.prepare(`
      INSERT INTO sessions (id, sessionId, sessionPath)
      VALUES (?, ?, ?)
    `).run('test-session', 'test-session', '/test/path.jsonl');
    
    // Insert test messages
    const testMessages = [
      {
        id: 'summary-1',
        sessionId: 'test-session',
        type: 'summary',
        timestamp: new Date().toISOString(),
        projectName: 'test-project',
        activeFile: 'test.ts'
      },
      {
        id: 'user-1',
        sessionId: 'test-session',
        type: 'user',
        timestamp: new Date().toISOString(),
        userText: 'Hello Claude'
      },
      {
        id: 'assistant-1',
        sessionId: 'test-session',
        type: 'assistant',
        timestamp: new Date().toISOString(),
        assistantText: 'Hello! How can I help?'
      }
    ];
    
    for (const msg of testMessages) {
      const columns = Object.keys(msg).join(', ');
      const placeholders = Object.keys(msg).map(() => '?').join(', ');
      const values = Object.values(msg);
      
      ccDb.prepare(`
        INSERT INTO messages (${columns})
        VALUES (${placeholders})
      `).run(...values);
    }
    
    ccDb.close();
    
    // Start pipeline
    await pipeline.start();
    
    // Manually trigger session processing
    await pipeline.processSessionManually('test-session');
    
    // Check ELIA database
    const eliaDb = getEliaDatabase();
    
    // Check conversation was created
    const conversation = eliaDb.prepare(`
      SELECT * FROM conversations WHERE session_id = ?
    `).get('test-session');
    
    expect(conversation).toBeDefined();
    expect(conversation.project_name).toBe('test-project');
    expect(conversation.active_file).toBe('test.ts');
    expect(conversation.message_count).toBe(2); // user + assistant (summary excluded)
    
    // Check messages were transformed
    const messages = eliaDb.prepare(`
      SELECT * FROM messages WHERE conversation_id = ? ORDER BY timestamp
    `).all(conversation.id);
    
    expect(messages).toHaveLength(2);
    expect(messages[0].role).toBe('user');
    expect(messages[0].content).toBe('Hello Claude');
    expect(messages[1].role).toBe('assistant');
    expect(messages[1].content).toBe('Hello! How can I help?');
    
    eliaDb.close();
  });
  
  it('should handle tool result masquerading in ELIA transformation', async () => {
    // Setup Claude Code data with tool result masquerading
    const ccDb = initializeDatabase();
    
    ccDb.prepare(`
      INSERT INTO sessions (id, sessionId, sessionPath)
      VALUES (?, ?, ?)
    `).run('tool-session', 'tool-session', '/test/tool.jsonl');
    
    // Tool result masquerading as user message
    ccDb.prepare(`
      INSERT INTO messages (id, sessionId, type, timestamp, userText, toolUseResultId, toolUseResultName)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      'tool-result-1',
      'tool-session',
      'user',
      new Date().toISOString(),
      'file contents here',
      'read-123',
      'Read'
    );
    
    ccDb.close();
    
    await pipeline.start();
    await pipeline.processSessionManually('tool-session');
    
    const eliaDb = getEliaDatabase();
    
    const conversation = eliaDb.prepare(`
      SELECT * FROM conversations WHERE session_id = ?
    `).get('tool-session');
    
    const messages = eliaDb.prepare(`
      SELECT * FROM messages WHERE conversation_id = ?
    `).all(conversation.id);
    
    expect(messages).toHaveLength(1);
    expect(messages[0].role).toBe('assistant'); // Tool result becomes assistant message
    expect(messages[0].content).toBe('Tool result from Read');
    expect(messages[0].original_type).toBe('user'); // Remember original type
    
    // Check tool results are properly structured
    const toolResults = JSON.parse(messages[0].tool_results);
    expect(toolResults).toHaveLength(1);
    expect(toolResults[0].tool_call_id).toBe('read-123');
    expect(toolResults[0].output).toBe('file contents here');
    
    eliaDb.close();
  });
  
  it('should handle empty sessions gracefully', async () => {
    const ccDb = initializeDatabase();
    
    // Empty session
    ccDb.prepare(`
      INSERT INTO sessions (id, sessionId, sessionPath)
      VALUES (?, ?, ?)
    `).run('empty-session', 'empty-session', '/test/empty.jsonl');
    
    ccDb.close();
    
    await pipeline.start();
    
    // Should not throw error
    await expect(pipeline.processSessionManually('empty-session')).resolves.not.toThrow();
    
    // Should not create conversation for empty session
    const eliaDb = getEliaDatabase();
    const conversation = eliaDb.prepare(`
      SELECT * FROM conversations WHERE session_id = ?
    `).get('empty-session');
    
    expect(conversation).toBeUndefined();
    eliaDb.close();
  });
  
  it('should update existing conversations correctly', async () => {
    // Initial setup
    const ccDb = initializeDatabase();
    
    ccDb.prepare(`
      INSERT INTO sessions (id, sessionId, sessionPath)
      VALUES (?, ?, ?)
    `).run('update-session', 'update-session', '/test/update.jsonl');
    
    ccDb.prepare(`
      INSERT INTO messages (id, sessionId, type, timestamp, userText)
      VALUES (?, ?, ?, ?, ?)
    `).run('msg-1', 'update-session', 'user', new Date().toISOString(), 'First message');
    
    ccDb.close();
    
    await pipeline.start();
    await pipeline.processSessionManually('update-session');
    
    // Verify initial state
    let eliaDb = getEliaDatabase();
    let conversation = eliaDb.prepare(`
      SELECT * FROM conversations WHERE session_id = ?
    `).get('update-session');
    
    expect(conversation.message_count).toBe(1);
    eliaDb.close();
    
    // Add more messages
    const ccDb2 = getDatabase();
    ccDb2.prepare(`
      INSERT INTO messages (id, sessionId, type, timestamp, assistantText)
      VALUES (?, ?, ?, ?, ?)
    `).run('msg-2', 'update-session', 'assistant', new Date().toISOString(), 'Response');
    
    ccDb2.close();
    
    // Process again
    await pipeline.processSessionManually('update-session');
    
    // Verify updated state
    eliaDb = getEliaDatabase();
    conversation = eliaDb.prepare(`
      SELECT * FROM conversations WHERE session_id = ?
    `).get('update-session');
    
    expect(conversation.message_count).toBe(2);
    
    const messages = eliaDb.prepare(`
      SELECT * FROM messages WHERE conversation_id = ? ORDER BY timestamp
    `).all(conversation.id);
    
    expect(messages).toHaveLength(2);
    expect(messages[0].content).toBe('First message');
    expect(messages[1].content).toBe('Response');
    
    eliaDb.close();
  });
});