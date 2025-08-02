# System Patterns

## Core Architecture
WTE pipeline: Watch JSONL files → Transform to structured data → Execute DB inserts. UUID-based deduplication. ES modules.

## Key Technical Solutions
- **Chokidar Fix**: Directory watching vs glob patterns for Docker volumes
- **Startup Sync**: Initial sync on watcher startup prevents gaps
- **WAL Mode**: SQLite Write-Ahead Logging for concurrent access
- **Docker Volumes**: Read-write mounts required for file watching

## Claude Code Quirks
Task tool creates isolated sidechain contexts (isSidechain: true, parentUuid: null). Multi-threading architecture. Tool results masquerade as user messages with metadata.

**CRITICAL: NEVER RUN TUI APPLICATIONS FROM WITHIN CLAUDE CODE** - Running textual/TUI apps from Claude Code will cause terminal conflicts and hanging processes.

## ELIA Requirements
Tool result normalization needed. Simplified conversation → messages schema. Address user message masquerading.