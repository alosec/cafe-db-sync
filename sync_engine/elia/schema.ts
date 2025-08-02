import Database from 'better-sqlite3';
import { homedir } from 'os';
import { join } from 'path';
import { mkdirSync } from 'fs';

export const ELIA_DB_PATH = process.env.NODE_ENV === 'production' 
  ? '/data/elia_chat.db'
  : join(homedir(), '.local', 'share', 'cafe-db', 'elia_chat.db');

export function initializeEliaDatabase(): Database.Database {
  const dbDir = process.env.NODE_ENV === 'production' 
    ? '/data'
    : join(homedir(), '.local', 'share', 'cafe-db');
  mkdirSync(dbDir, { recursive: true });
  
  const db = new Database(ELIA_DB_PATH);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  
  createEliaTables(db);
  return db;
}

function createEliaTables(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS chat (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      model TEXT NOT NULL,
      title TEXT,
      started_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      archived BOOLEAN DEFAULT 0,
      -- Additional metadata from Claude Code sync
      session_id TEXT UNIQUE,
      project_name TEXT,
      active_file TEXT,
      working_directory TEXT,
      platform TEXT
    );
    
    CREATE TABLE IF NOT EXISTS message (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      chat_id INTEGER NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('user', 'assistant', 'system')),
      content TEXT NOT NULL,
      timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
      model TEXT,
      
      -- Additional metadata from Claude Code sync
      meta TEXT, -- JSON for tool_calls, tool_results, attachments, etc.
      parent_id INTEGER,
      
      -- Original Claude Code metadata for tracking
      original_type TEXT, -- 'summary', 'user', 'assistant'
      original_id TEXT, -- original message UUID
      is_sidechain BOOLEAN DEFAULT 0,
      
      FOREIGN KEY(chat_id) REFERENCES chat(id) ON DELETE CASCADE,
      FOREIGN KEY(parent_id) REFERENCES message(id)
    );
    
    CREATE TABLE IF NOT EXISTS system_prompt (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      prompt TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    
    -- Indexes for performance
    CREATE INDEX IF NOT EXISTS idx_message_chat_id ON message(chat_id);
    CREATE INDEX IF NOT EXISTS idx_message_timestamp ON message(timestamp);
    CREATE INDEX IF NOT EXISTS idx_message_role ON message(role);
    CREATE INDEX IF NOT EXISTS idx_chat_session_id ON chat(session_id);
    CREATE INDEX IF NOT EXISTS idx_chat_started_at ON chat(started_at);
  `);
}

export function getEliaDatabase(): Database.Database {
  return new Database(ELIA_DB_PATH);
}