#!/usr/bin/env tsx
// Migration script from Claude Code schema to ELIA schema

import { getDatabase } from './execute/schema.js';
import { initializeEliaDatabase, getEliaDatabase } from './elia/schema.js';
import { transformToElia } from './elia/transform.js';

interface MigrationStats {
  sessionsProcessed: number;
  conversationsCreated: number;
  messagesTransformed: number;
  errors: string[];
}

export async function migrateToElia(): Promise<MigrationStats> {
  console.log('Starting migration from Claude Code to ELIA schema...');
  
  const sourceDb = getDatabase();
  const targetDb = initializeEliaDatabase();
  
  const stats: MigrationStats = {
    sessionsProcessed: 0,
    conversationsCreated: 0,
    messagesTransformed: 0,
    errors: []
  };
  
  try {
    // Get all sessions from source
    const sessions = sourceDb.prepare(`
      SELECT DISTINCT sessionId, sessionPath 
      FROM sessions 
      ORDER BY created
    `).all() as Array<{sessionId: string, sessionPath: string}>;
    
    console.log(`Found ${sessions.length} sessions to migrate`);
    
    for (const session of sessions) {
      try {
        await migrateSession(sourceDb, targetDb, session, stats);
        stats.sessionsProcessed++;
        
        if (stats.sessionsProcessed % 10 === 0) {
          console.log(`Progress: ${stats.sessionsProcessed}/${sessions.length} sessions`);
        }
      } catch (error) {
        stats.errors.push(`Session ${session.sessionId}: ${error}`);
        console.error(`Failed to migrate session ${session.sessionId}:`, error);
      }
    }
    
    console.log('Migration complete!');
    console.log(`Sessions: ${stats.sessionsProcessed}`);
    console.log(`Conversations: ${stats.conversationsCreated}`);
    console.log(`Messages: ${stats.messagesTransformed}`);
    console.log(`Errors: ${stats.errors.length}`);
    
    if (stats.errors.length > 0) {
      console.log('\\nFirst 5 errors:');
      stats.errors.slice(0, 5).forEach(error => console.log(`  ${error}`));
    }
    
  } finally {
    sourceDb.close();
    targetDb.close();
  }
  
  return stats;
}

async function migrateSession(
  sourceDb: any, 
  targetDb: any, 
  session: {sessionId: string, sessionPath: string}, 
  stats: MigrationStats
) {
  // Get all messages for this session
  const messages = sourceDb.prepare(`
    SELECT 
      m.*,
      GROUP_CONCAT(tu.id) as tool_use_ids,
      GROUP_CONCAT(tu.toolName) as tool_names,
      GROUP_CONCAT(tu.parameters) as tool_parameters,
      GROUP_CONCAT(tur.output) as tool_outputs,
      GROUP_CONCAT(att.type || ':' || COALESCE(att.text, att.url, '')) as attachments
    FROM messages m
    LEFT JOIN tool_uses tu ON m.id = tu.messageId
    LEFT JOIN tool_use_results tur ON tu.id = tur.toolUseId
    LEFT JOIN attachments att ON m.id = att.messageId
    WHERE m.sessionId = ?
    GROUP BY m.id
    ORDER BY m.timestamp
  `).all(session.sessionId);
  
  if (messages.length === 0) {
    console.log(`Skipping empty session: ${session.sessionId}`);
    return;
  }
  
  // Transform to ELIA format
  const eliaResult = transformToElia(messages, session.sessionId, session.sessionPath);
  
  // Insert conversation
  const insertConversation = targetDb.prepare(`
    INSERT INTO conversations (
      id, session_id, project_name, active_file, working_directory, 
      platform, created_at, updated_at, message_count
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  
  insertConversation.run(
    eliaResult.conversation.id,
    eliaResult.conversation.session_id,
    eliaResult.conversation.project_name,
    eliaResult.conversation.active_file,
    eliaResult.conversation.working_directory,
    eliaResult.conversation.platform,
    eliaResult.conversation.created_at,
    eliaResult.conversation.updated_at,
    eliaResult.conversation.message_count
  );
  
  stats.conversationsCreated++;
  
  // Insert messages
  const insertMessage = targetDb.prepare(`
    INSERT INTO messages (
      id, conversation_id, role, content, timestamp, is_sidechain,
      tool_calls, tool_results, attachments, original_type, original_id, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  
  for (const message of eliaResult.messages) {
    insertMessage.run(
      message.id,
      message.conversation_id,
      message.role,
      message.content,
      message.timestamp,
      message.is_sidechain ? 1 : 0,
      message.tool_calls ? JSON.stringify(message.tool_calls) : null,
      message.tool_results ? JSON.stringify(message.tool_results) : null,
      message.attachments ? JSON.stringify(message.attachments) : null,
      message.original_type,
      message.original_id,
      message.created_at
    );
    
    stats.messagesTransformed++;
  }
  
  // Add any transformation errors to stats
  stats.errors.push(...eliaResult.errors);
}

// CLI execution
if (import.meta.url === `file://${process.argv[1]}`) {
  migrateToElia()
    .then(() => process.exit(0))
    .catch((error) => {
      console.error('Migration failed:', error);
      process.exit(1);
    });
}