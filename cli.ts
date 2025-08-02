#!/usr/bin/env node
// CLI interface for cafe-db-sync
import { runClaudeCodeSync, startWatching, startWatchingWithElia } from './sync_engine/claude_code/index.js';
function usage() {
  console.log(`
cafe-db-sync CLI

Commands:
  sync      Run one-time sync of all JSONL files
  start     Start real-time watcher daemon (Claude Code only)
  elia      Start real-time watcher with ELIA pipeline
  stop      Use "docker compose down" to stop
  status    Use "docker compose ps" to check status
  help      Show this help
`);
}

async function sync() {
  console.log('Running one-time sync...');
  await runClaudeCodeSync();
  console.log('Sync complete.');
}

async function startDaemon() {
  console.log('Starting watcher daemon...');
  
  const watcher = await startWatching();
  
  process.on('SIGINT', () => {
    console.log('\nShutting down watcher...');
    watcher.close();
    process.exit(0);
  });
  
  process.on('SIGTERM', () => {
    watcher.close();
    process.exit(0);
  });
  
  console.log('Watcher daemon started.');
}

async function startEliaDaemon() {
  console.log('Starting ELIA pipeline daemon...');
  
  const { watcher, eliaPipeline } = await startWatchingWithElia();
  
  process.on('SIGINT', () => {
    console.log('\nShutting down ELIA pipeline...');
    eliaPipeline.stop();
    watcher.close();
    process.exit(0);
  });
  
  process.on('SIGTERM', () => {
    eliaPipeline.stop();
    watcher.close();
    process.exit(0);
  });
  
  console.log('ELIA pipeline daemon started.');
}

function stopDaemon() {
  console.log('Use "docker compose down" to stop the watcher.');
}

function status() {
  console.log('Use "docker compose ps" to check watcher status.');
}

async function main() {
  const command = process.argv[2];
  
  switch (command) {
    case 'sync':
      await sync();
      break;
    case 'start':
      await startDaemon();
      break;
    case 'elia':
      await startEliaDaemon();
      break;
    case 'stop':
      stopDaemon();
      break;
    case 'status':
      status();
      break;
    case 'help':
    case undefined:
      usage();
      break;
    default:
      console.error(`Unknown command: ${command}`);
      usage();
      process.exit(1);
  }
}

main().catch(console.error);