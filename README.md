# Claude Code DB Sync

A robust sync engine that converts Claude Code conversation logs from JSONL format to SQLite databases, enabling powerful query capabilities and integration with chat applications.

## Overview

This tool provides a one-way synchronization daemon that:
- Monitors Claude Code session logs in `~/.claude/projects/`
- Transforms JSONL conversation data into structured SQLite databases
- Stores synchronized data in `~/.local/share/` for persistent access
- Includes deduplication and conflict resolution
- Supports integration with chat applications like Elia

## Key Features

- **Real-time Sync**: File system watchers for immediate JSONL processing
- **Deduplication**: Intelligent handling of duplicate entries and conflict resolution
- **SQLite Storage**: Structured database storage with optimized schemas
- **TypeScript/Node.js**: Modern, type-safe implementation
- **Docker Support**: Containerized deployment option
- **Test Coverage**: Comprehensive test suite with Vitest
- **CLI Interface**: Command-line tools for management and debugging

## Architecture

The sync engine follows a modular "WTE" (Watch-Transform-Execute) pattern:

```
┌─────────────┐    ┌─────────────┐    ┌─────────────┐
│   WATCH     │───▶│ TRANSFORM   │───▶│  EXECUTE    │
│ JSONL Files │    │ Parse & Map │    │ Store in DB │
└─────────────┘    └─────────────┘    └─────────────┘
```

- **Watch**: File system monitoring with chokidar
- **Transform**: JSONL parsing and data transformation
- **Execute**: SQLite database operations with transaction logging

## Installation

```bash
npm install
npm run dev  # Development mode
npm run cli  # CLI interface
```

## Usage

### Basic Sync
```bash
npm run dev
```

### CLI Operations
```bash
npm run cli
```

### Docker Deployment
```bash
docker-compose up -d
```

## Integration

This sync engine is designed to work with:
- **Claude Code**: Primary data source
- **Elia Chat**: Integrated chat client
- **Memory MCP**: Conversation memory services

## Development

```bash
npm test        # Run test suite
npm run dev     # Development with hot reload
```

## Architecture Details

### Core Components

- `sync_engine/`: Main synchronization logic
  - `claude_code/`: Claude Code specific parsers and transformers
  - `elia/`: Elia chat integration
  - `execute/`: Database operations and schema management
  - `watchers/`: File system monitoring

- `bridge/`: Inter-process communication
  - `server.ts`: TypeScript bridge server
  - `python_client.py`: Python client interface

- `tests/`: Comprehensive test coverage

### Database Schema

The engine creates optimized SQLite schemas for:
- Conversation sessions and metadata
- Message threading and timestamps
- Tool usage and parameters
- File attachments and media
- Transaction logging for reliability

## Contributing

This is part of the broader memorymcp.dev ecosystem for multi-agent development workflows.

## License

MIT License - see LICENSE file for details

---

Part of the [memorymcp.dev](https://memorymcp.dev) ecosystem for advanced Claude Code conversation management and multi-agent development workflows.