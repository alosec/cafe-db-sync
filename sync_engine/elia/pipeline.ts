import { DatabaseWatcher } from '../watchers/database_watcher.js';
import { getDatabase } from '../execute/schema.js';
import { initializeEliaDatabase } from './schema.js';
import { transformToElia } from './transform.js';
import type { DatabaseChange } from '../watchers/database_watcher.js';

function retryDatabaseOperation<T>(operation: () => T, maxRetries: number = 5): T {
  let lastError: Error;
  
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      return operation();
    } catch (error: any) {
      lastError = error;
      
      // Check if this is a SQLite busy error
      if (error.code === 'SQLITE_BUSY' || error.message?.includes('database is locked')) {
        const delay = Math.min(100 * Math.pow(2, attempt - 1), 2000); // Exponential backoff, max 2s
        console.warn(`ELIA_PIPELINE: Database busy, retrying in ${delay}ms (attempt ${attempt}/${maxRetries})`);
        
        // Sleep for the delay period
        const start = Date.now();
        while (Date.now() - start < delay) {
          // Busy wait for small delays to avoid async complexity
        }
        
        if (attempt < maxRetries) continue;
      }
      
      // Re-throw non-retry errors immediately
      throw error;
    }
  }
  
  throw lastError!;
}

export class EliaPipeline {
  private dbWatcher: DatabaseWatcher;
  private running: boolean = false;
  
  constructor() {
    this.dbWatcher = new DatabaseWatcher();
    this.setupEventHandlers();
  }
  
  private setupEventHandlers(): void {
    // Listen for batch operations (session sync completion)
    this.dbWatcher.onBatchOperation((change) => {
      console.log(`ELIA_PIPELINE: Batch operation detected for session ${change.sessionId}`);
      this.processSession(change.sessionId);
    });
    
    // Listen for individual message inserts (real-time updates)
    this.dbWatcher.onMessageInsert((change) => {
      console.log(`ELIA_PIPELINE: New message in session ${change.sessionId}`);
      // For now, process entire session. Could optimize to process just the new message
      this.processSession(change.sessionId);
    });
    
    this.dbWatcher.on('error', (error) => {
      console.error('ELIA_PIPELINE: Database watcher error:', error);
    });
  }
  
  async start(): Promise<void> {
    if (this.running) {
      console.log('ELIA pipeline already running');
      return;
    }
    
    console.log('Starting ELIA transformation pipeline...');
    this.running = true;
    
    // Initialize ELIA database
    initializeEliaDatabase();
    
    // Start watching for database changes
    this.dbWatcher.start();
    
    console.log('ELIA pipeline started - watching for Claude Code database changes');
  }
  
  stop(): void {
    if (!this.running) return;
    
    console.log('Stopping ELIA pipeline');
    this.running = false;
    this.dbWatcher.stop();
  }
  
  private async processSession(sessionId: string): Promise<void> {
    return retryDatabaseOperation(() => {
      console.log(`ELIA_PIPELINE: Processing session ${sessionId}`);
      
      // Get all messages for this session from Claude Code database
      const sourceDb = getDatabase();
      
      let messages: any[];
      let sessionPath: string;
      
      try {
        messages = sourceDb.prepare(`
          SELECT 
            m.*,
            s.sessionPath
          FROM messages m
          JOIN sessions s ON m.sessionId = s.sessionId
          WHERE m.sessionId = ?
          ORDER BY m.timestamp
        `).all(sessionId);
        
        if (messages.length === 0) {
          console.log(`ELIA_PIPELINE: No messages found for session ${sessionId}`);
          return;
        }
        
        sessionPath = messages[0].sessionPath;
      } finally {
        sourceDb.close();
      }
      
      // Transform to ELIA format
      const eliaResult = transformToElia(messages, sessionId, sessionPath);
      
      if (eliaResult.errors.length > 0) {
        console.warn(`ELIA_PIPELINE: Transformation warnings for ${sessionId}:`, eliaResult.errors.slice(0, 3));
      }
      
      // Insert/update in ELIA database with transaction
      const targetDb = initializeEliaDatabase();
      
      try {
        // Wrap in transaction for atomicity
        const transaction = targetDb.transaction((chatData: any, messages: any[]) => {
          console.log(`ELIA_PIPELINE: Upserting chat for session ${chatData.session_id}`);
          
          // Check if chat already exists by session_id
          const existingChat = targetDb.prepare('SELECT id FROM chat WHERE session_id = ?').get(chatData.session_id);
          
          let chatId: number;
          if (existingChat) {
            // Update existing chat
            chatId = existingChat.id;
            const updateChat = targetDb.prepare(`
              UPDATE chat SET 
                model = ?, title = ?, project_name = ?, active_file = ?, 
                working_directory = ?, platform = ?
              WHERE id = ?
            `);
            
            updateChat.run(
              chatData.model,
              chatData.title,
              chatData.project_name,
              chatData.active_file,
              chatData.working_directory,
              chatData.platform,
              chatId
            );
            
            console.log(`ELIA_PIPELINE: Updated existing chat ${chatId}`);
          } else {
            // Insert new chat
            const insertChat = targetDb.prepare(`
              INSERT INTO chat (
                model, title, session_id, project_name, active_file, 
                working_directory, platform, started_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            `);
            
            const chatResult = insertChat.run(
              chatData.model,
              chatData.title,
              chatData.session_id,
              chatData.project_name,
              chatData.active_file,
              chatData.working_directory,
              chatData.platform,
              chatData.started_at
            );
            
            chatId = chatResult.lastInsertRowid as number;
            console.log(`ELIA_PIPELINE: Created new chat ${chatId}`);
          }
          
          // Clear existing messages for this chat
          const deleteResult = targetDb.prepare('DELETE FROM message WHERE chat_id = ?').run(chatId);
          console.log(`ELIA_PIPELINE: Deleted ${deleteResult.changes} existing messages`);
          
          // Insert messages
          const insertMessage = targetDb.prepare(`
            INSERT INTO message (
              chat_id, role, content, timestamp, model, meta,
              original_type, original_id, is_sidechain
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
          `);
          
          console.log(`ELIA_PIPELINE: Inserting ${messages.length} messages for chat ${chatId}`);
          for (const message of messages) {
            // Build meta JSON from tool calls, results, attachments
            const meta: any = {};
            if (message.tool_calls) meta.tool_calls = message.tool_calls;
            if (message.tool_results) meta.tool_results = message.tool_results;
            if (message.attachments) meta.attachments = message.attachments;
            
            insertMessage.run(
              chatId,
              message.role,
              message.content,
              message.timestamp,
              chatData.model, // Use chat model for consistency
              Object.keys(meta).length > 0 ? JSON.stringify(meta) : null,
              message.original_type,
              message.original_id,
              message.is_sidechain ? 1 : 0
            );
          }
        });
        
        // Execute transaction
        transaction(eliaResult.chat, eliaResult.messages);
        
        console.log(`ELIA_PIPELINE: Transformed ${eliaResult.messages.length} messages for session ${sessionId}`);
        
      } finally {
        targetDb.close();
      }
      
    }, 5); // 5 retries for the entire operation
  }
  
  // Manual session processing (for testing/debugging)
  async processSessionManually(sessionId: string): Promise<void> {
    return this.processSession(sessionId);
  }
  
  isRunning(): boolean {
    return this.running;
  }
}