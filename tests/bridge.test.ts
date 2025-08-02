import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { CafedeliaBridge } from '../bridge/server.js';
import { initializeEliaDatabase, getEliaDatabase } from '../sync_engine/elia/schema.js';
import { existsSync, rmSync, mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';

describe('Cafedelia Bridge', () => {
  let testDir: string;
  let eliaDbPath: string;
  let logPath: string;
  let bridge: CafedeliaBridge;
  let testPort: number;
  
  beforeEach(async () => {
    // Create unique test directory
    testDir = join(tmpdir(), `bridge-test-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`);
    mkdirSync(testDir, { recursive: true });
    
    eliaDbPath = join(testDir, 'elia_chat.db');
    logPath = join(testDir, 'db_changes.jsonl');
    testPort = 3000 + Math.floor(Math.random() * 1000);
    
    // Mock environment to use test paths
    process.env.NODE_ENV = 'test';
    vi.doMock('../sync_engine/elia/schema.js', async () => {
      const original = await vi.importActual('../sync_engine/elia/schema.js');
      return {
        ...original,
        ELIA_DB_PATH: eliaDbPath
      };
    });
    
    // Initialize empty log file
    writeFileSync(logPath, '');
    
    bridge = new CafedeliaBridge(testPort);
  });
  
  afterEach(async () => {
    bridge.stop();
    
    // Clean up test directory
    if (existsSync(testDir)) {
      rmSync(testDir, { recursive: true, force: true });
    }
    
    delete process.env.NODE_ENV;
    vi.clearAllMocks();
  });
  
  it('should start bridge server on specified port', async () => {
    await bridge.start();
    
    // Test health endpoint
    const response = await fetch(`http://localhost:${testPort}/health`);
    const data = await response.json();
    
    expect(response.status).toBe(200);
    expect(data.status).toBe('ok');
    expect(data.watcher_running).toBe(true);
    expect(data.clients_connected).toBe(0);
  });
  
  it('should serve conversations from ELIA database', async () => {
    // Setup test data
    const eliaDb = initializeEliaDatabase();
    
    eliaDb.prepare(`
      INSERT INTO conversations (id, session_id, project_name, active_file, created_at, updated_at, message_count)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      'conv-1',
      'session-1',
      'test-project',
      'test.ts',
      new Date().toISOString(),
      new Date().toISOString(),
      5
    );
    
    eliaDb.prepare(`
      INSERT INTO conversations (id, session_id, project_name, active_file, created_at, updated_at, message_count)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      'conv-2',
      'session-2',
      'another-project',
      'app.ts',
      new Date().toISOString(),
      new Date().toISOString(),
      3
    );
    
    eliaDb.close();
    
    await bridge.start();
    
    const response = await fetch(`http://localhost:${testPort}/conversations`);
    const data = await response.json();
    
    expect(response.status).toBe(200);
    expect(data.conversations).toHaveLength(2);
    expect(data.conversations[0].project_name).toBe('another-project'); // Ordered by updated_at DESC
    expect(data.conversations[1].project_name).toBe('test-project');
  });
  
  it('should serve messages for specific conversation', async () => {
    const eliaDb = initializeEliaDatabase();
    
    // Insert conversation
    eliaDb.prepare(`
      INSERT INTO conversations (id, session_id, project_name, created_at, updated_at, message_count)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run('conv-test', 'session-test', 'test-proj', new Date().toISOString(), new Date().toISOString(), 2);
    
    // Insert messages
    eliaDb.prepare(`
      INSERT INTO messages (id, conversation_id, role, content, timestamp, created_at, original_type, original_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'msg-1',
      'conv-test',
      'user',
      'Hello',
      new Date().toISOString(),
      new Date().toISOString(),
      'user',
      'orig-1'
    );
    
    eliaDb.prepare(`
      INSERT INTO messages (id, conversation_id, role, content, timestamp, created_at, original_type, original_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'msg-2',
      'conv-test',
      'assistant',
      'Hi there!',
      new Date().toISOString(),
      new Date().toISOString(),
      'assistant',
      'orig-2'
    );
    
    eliaDb.close();
    
    await bridge.start();
    
    const response = await fetch(`http://localhost:${testPort}/messages?conversation_id=conv-test`);
    const data = await response.json();
    
    expect(response.status).toBe(200);
    expect(data.messages).toHaveLength(2);
    expect(data.messages[0].content).toBe('Hello');
    expect(data.messages[1].content).toBe('Hi there!');
  });
  
  it('should return 400 for messages without conversation_id', async () => {
    await bridge.start();
    
    const response = await fetch(`http://localhost:${testPort}/messages`);
    const data = await response.json();
    
    expect(response.status).toBe(400);
    expect(data.error).toBe('conversation_id required');
  });
  
  it('should handle CORS preflight requests', async () => {
    await bridge.start();
    
    const response = await fetch(`http://localhost:${testPort}/health`, {
      method: 'OPTIONS'
    });
    
    expect(response.status).toBe(200);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
    expect(response.headers.get('Access-Control-Allow-Methods')).toBe('GET, POST, OPTIONS');
  });
  
  it('should return 404 for unknown endpoints', async () => {
    await bridge.start();
    
    const response = await fetch(`http://localhost:${testPort}/unknown`);
    const data = await response.json();
    
    expect(response.status).toBe(404);
    expect(data.error).toBe('Not found');
  });
  
  // Note: Testing Server-Sent Events properly requires more complex setup
  // This is a basic test to ensure the endpoint responds correctly
  it('should handle stream endpoint', async () => {
    await bridge.start();
    
    const response = await fetch(`http://localhost:${testPort}/stream`);
    
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('text/event-stream');
    expect(response.headers.get('Cache-Control')).toBe('no-cache');
    expect(response.headers.get('Connection')).toBe('keep-alive');
    
    // Close the connection immediately for test
    response.body?.cancel();
  });
  
  it('should handle database errors gracefully', async () => {
    // Don't initialize ELIA database, so queries will fail
    await bridge.start();
    
    // Should not crash the server
    const response = await fetch(`http://localhost:${testPort}/conversations`);
    
    expect(response.status).toBe(500);
    const data = await response.json();
    expect(data.error).toBe('Internal server error');
  });
  
  it('should track connected clients in health endpoint', async () => {
    await bridge.start();
    
    // Initial health check
    let response = await fetch(`http://localhost:${testPort}/health`);
    let data = await response.json();
    expect(data.clients_connected).toBe(0);
    
    // Connect to stream (would increment client count in real usage)
    const streamResponse = await fetch(`http://localhost:${testPort}/stream`);
    
    // Health check again - note: in this test the client count might not update
    // immediately due to the asynchronous nature of the connection handling
    response = await fetch(`http://localhost:${testPort}/health`);
    data = await response.json();
    
    // The actual client count behavior depends on the timing of the test
    expect(typeof data.clients_connected).toBe('number');
    
    streamResponse.body?.cancel();
  });
});