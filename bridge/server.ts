#!/usr/bin/env tsx
// HTTP bridge server for Python/Cafedelia integration

import { createServer } from 'http';
import { URL } from 'url';
import { getEliaDatabase } from '../sync_engine/elia/schema.js';
import { DatabaseWatcher } from '../sync_engine/watchers/database_watcher.js';

interface BridgeServer {
  port: number;
  server: any;
  watcher?: DatabaseWatcher;
}

export class CafedeliaBridge {
  private server: BridgeServer;
  private clients: Set<any> = new Set();
  
  constructor(port: number = 3001) {
    this.server = {
      port,
      server: null
    };
  }
  
  start(): Promise<void> {
    return new Promise((resolve) => {
      this.server.server = createServer(this.handleRequest.bind(this));
      
      this.server.server.listen(this.server.port, () => {
        console.log(`Cafedelia bridge server running on port ${this.server.port}`);
        
        // Start watching for database changes
        this.startDatabaseWatcher();
        
        resolve();
      });
    });
  }
  
  private startDatabaseWatcher(): void {
    this.server.watcher = new DatabaseWatcher();
    
    this.server.watcher.on('change', (change) => {
      // Broadcast database changes to connected clients
      this.broadcast({
        type: 'database_change',
        change
      });
    });
    
    this.server.watcher.start();
    console.log('Bridge: Database watcher started');
  }
  
  private handleRequest(req: any, res: any): void {
    const url = new URL(req.url, `http://localhost:${this.server.port}`);
    
    // CORS headers
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    
    if (req.method === 'OPTIONS') {
      res.writeHead(200);
      res.end();
      return;
    }
    
    try {
      switch (url.pathname) {
        case '/conversations':
          this.handleGetConversations(req, res);
          break;
        case '/messages':
          this.handleGetMessages(req, res, url.searchParams);
          break;
        case '/stream':
          this.handleStream(req, res);
          break;
        case '/health':
          this.handleHealth(req, res);
          break;
        default:
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Not found' }));
      }
    } catch (error) {
      console.error('Bridge request error:', error);
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Internal server error' }));
    }
  }
  
  private handleGetConversations(req: any, res: any): void {
    const db = getEliaDatabase();
    
    const conversations = db.prepare(`
      SELECT * FROM conversations 
      ORDER BY updated_at DESC 
      LIMIT 100
    `).all();
    
    db.close();
    
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ conversations }));
  }
  
  private handleGetMessages(req: any, res: any, params: URLSearchParams): void {
    const conversationId = params.get('conversation_id');
    
    if (!conversationId) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'conversation_id required' }));
      return;
    }
    
    const db = getEliaDatabase();
    
    const messages = db.prepare(`
      SELECT * FROM messages 
      WHERE conversation_id = ? 
      ORDER BY timestamp ASC
    `).all(conversationId);
    
    db.close();
    
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ messages }));
  }
  
  private handleStream(req: any, res: any): void {
    // Server-Sent Events for real-time updates
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive'
    });
    
    // Add client to set
    this.clients.add(res);
    
    // Send initial connection message
    res.write(`data: ${JSON.stringify({ type: 'connected' })}\\n\\n`);
    
    // Remove client when connection closes
    req.on('close', () => {
      this.clients.delete(res);
    });
  }
  
  private handleHealth(req: any, res: any): void {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ 
      status: 'ok',
      watcher_running: this.server.watcher?.isWatching() || false,
      clients_connected: this.clients.size
    }));
  }
  
  private broadcast(data: any): void {
    const message = `data: ${JSON.stringify(data)}\\n\\n`;
    
    for (const client of this.clients) {
      try {
        client.write(message);
      } catch (error) {
        console.error('Failed to send to client:', error);
        this.clients.delete(client);
      }
    }
  }
  
  stop(): void {
    if (this.server.watcher) {
      this.server.watcher.stop();
    }
    
    if (this.server.server) {
      this.server.server.close();
    }
    
    // Close all client connections
    for (const client of this.clients) {
      client.end();
    }
    this.clients.clear();
    
    console.log('Cafedelia bridge server stopped');
  }
}

// CLI execution
if (import.meta.url === `file://${process.argv[1]}`) {
  const bridge = new CafedeliaBridge();
  
  bridge.start().then(() => {
    console.log('Bridge server started. Press Ctrl+C to stop.');
  });
  
  process.on('SIGINT', () => {
    console.log('\\nStopping bridge server...');
    bridge.stop();
    process.exit(0);
  });
}