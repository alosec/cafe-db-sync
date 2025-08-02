# ELIA Integration

## Context
Cafedelia project uses ELIA chat format. Need to migrate from complex 6-table Claude Code schema to simplified 2-table ELIA format.

## Schema Simplification

### Current (6 tables)
- sessions, messages, tool_uses, tool_use_results, attachments, env_info

### Target (2 tables)
- conversations (session metadata)
- messages (simplified unified message format)

## Key Challenges

### Tool Result Masquerading
Claude Code tool results appear as user messages with metadata:
```json
{
  "type": "user",
  "toolUseResultId": "abc123",
  "toolUseResultName": "Read",
  "userText": "file contents..."
}
```

ELIA needs clean separation: tool calls vs tool results vs user messages.

### Message Normalization
- Summary messages → conversation metadata
- User/assistant messages → unified format
- Tool usage → embedded within messages
- Attachments → inline or referenced

## Migration Strategy
1. Extract conversation metadata from summary messages
2. Normalize tool result masquerading 
3. Flatten relational data into message JSON
4. Preserve essential debugging info
5. Maintain UUID deduplication