#!/usr/bin/env python3
"""
Simple terminal client for Cafedelia bridge
Subscribes to real-time updates and displays conversation data
"""

import asyncio
import aiohttp
import json
import sys
from datetime import datetime
from typing import Dict, List, Any

class TerminalBridgeClient:
    def __init__(self, base_url: str = "http://localhost:3001"):
        self.base_url = base_url
        self.session = None
        
    async def start(self):
        """Initialize client session"""
        self.session = aiohttp.ClientSession()
        
    async def stop(self):
        """Close client session"""
        if self.session:
            await self.session.close()
            
    async def health_check(self) -> Dict[str, Any]:
        """Check bridge server health"""
        try:
            async with self.session.get(f"{self.base_url}/health") as resp:
                if resp.status == 200:
                    return await resp.json()
                else:
                    return {"error": f"HTTP {resp.status}"}
        except Exception as e:
            return {"error": str(e)}
    
    async def get_conversations(self) -> List[Dict[str, Any]]:
        """Get all conversations"""
        try:
            async with self.session.get(f"{self.base_url}/conversations") as resp:
                if resp.status == 200:
                    data = await resp.json()
                    return data.get("conversations", [])
                else:
                    print(f"Error fetching conversations: HTTP {resp.status}")
                    return []
        except Exception as e:
            print(f"Error fetching conversations: {e}")
            return []
    
    async def get_messages(self, conversation_id: str) -> List[Dict[str, Any]]:
        """Get messages for conversation"""
        try:
            params = {"conversation_id": conversation_id}
            async with self.session.get(f"{self.base_url}/messages", params=params) as resp:
                if resp.status == 200:
                    data = await resp.json()
                    return data.get("messages", [])
                else:
                    print(f"Error fetching messages: HTTP {resp.status}")
                    return []
        except Exception as e:
            print(f"Error fetching messages: {e}")
            return []

def clear_screen():
    """Clear terminal screen"""
    print("\\033[2J\\033[H", end="")

def print_header():
    """Print application header"""
    print("=" * 80)
    print("🔗 CAFEDELIA BRIDGE TERMINAL CLIENT")
    print("=" * 80)
    print()

def print_health(health: Dict[str, Any]):
    """Print health status"""
    if "error" in health:
        print(f"❌ Bridge Status: {health['error']}")
    else:
        status = "🟢 ONLINE" if health.get("status") == "ok" else "🔴 OFFLINE"
        watcher = "👁️  WATCHING" if health.get("watcher_running") else "😴 SLEEPING"
        clients = health.get("clients_connected", 0)
        
        print(f"Bridge Status: {status}")
        print(f"Database Watcher: {watcher}")
        print(f"Connected Clients: {clients}")
    print()

def print_conversations(conversations: List[Dict[str, Any]]):
    """Print conversations table"""
    if not conversations:
        print("📭 No conversations found")
        return
        
    print(f"💬 CONVERSATIONS ({len(conversations)} total)")
    print("-" * 80)
    
    for i, conv in enumerate(conversations[:10], 1):  # Show first 10
        session_id = conv.get("session_id", "Unknown")[:20]
        project = conv.get("project_name", "No project")[:15]
        file = conv.get("active_file", "No file")[:20]
        count = conv.get("message_count", 0)
        updated = conv.get("updated_at", "")[:19].replace("T", " ")
        
        print(f"{i:2d}. {session_id:<20} {project:<15} {file:<20} {count:3d} msgs {updated}")
    
    if len(conversations) > 10:
        print(f"    ... and {len(conversations) - 10} more")
    print()

def print_recent_messages(conversations: List[Dict[str, Any]], messages_cache: Dict[str, List]):
    """Print recent messages from latest conversation"""
    if not conversations:
        return
        
    latest_conv = conversations[0]
    conv_id = latest_conv["id"]
    
    if conv_id not in messages_cache:
        return
        
    messages = messages_cache[conv_id]
    if not messages:
        return
        
    print(f"💭 RECENT MESSAGES - {latest_conv.get('project_name', 'Unknown Project')}")
    print("-" * 80)
    
    # Show last 5 messages
    for msg in messages[-5:]:
        role = msg.get("role", "unknown")
        content = msg.get("content", "")[:60]
        timestamp = msg.get("timestamp", "")[:19].replace("T", " ")
        
        role_emoji = {"user": "👤", "assistant": "🤖", "system": "⚙️"}.get(role, "❓")
        
        print(f"{role_emoji} {role:<9} {timestamp} {content}")
    print()

async def stream_updates(client: TerminalBridgeClient):
    """Stream real-time updates"""
    print("🔄 Starting real-time stream...")
    
    try:
        async with client.session.get(f"{client.base_url}/stream") as resp:
            async for line in resp.content:
                line = line.decode('utf-8').strip()
                
                if line.startswith('data: '):
                    try:
                        data = json.loads(line[6:])
                        update_type = data.get("type")
                        
                        timestamp = datetime.now().strftime("%H:%M:%S")
                        
                        if update_type == "connected":
                            print(f"[{timestamp}] ✅ Connected to bridge server")
                        elif update_type == "database_change":
                            change = data.get("change", {})
                            operation = change.get("operation")
                            table = change.get("table")
                            session_id = change.get("sessionId", "")[:20]
                            
                            print(f"[{timestamp}] 🔄 {operation.upper()} {table} ({session_id})")
                        else:
                            print(f"[{timestamp}] 📨 {update_type}: {data}")
                            
                    except json.JSONDecodeError:
                        continue
                        
    except Exception as e:
        print(f"❌ Stream error: {e}")

async def main():
    """Main application loop"""
    if len(sys.argv) > 1 and sys.argv[1] in ["--help", "-h"]:
        print("Usage: python3 terminal_client.py [bridge_url]")
        print("Default bridge URL: http://localhost:3001")
        return
    
    bridge_url = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:3001"
    client = TerminalBridgeClient(bridge_url)
    
    await client.start()
    
    try:
        # Check if we can connect
        health = await client.health_check()
        if "error" in health:
            print(f"❌ Cannot connect to bridge at {bridge_url}")
            print(f"Error: {health['error']}")
            print("Make sure the bridge server is running:")
            print("  tsx bridge/server.ts")
            return
        
        print("🚀 Starting terminal client...")
        print("Press Ctrl+C to exit")
        print()
        
        # Cache for messages to avoid repeated API calls
        messages_cache: Dict[str, List] = {}
        
        # Create tasks for periodic updates and streaming
        async def periodic_update():
            while True:
                try:
                    clear_screen()
                    print_header()
                    
                    # Get health status
                    health = await client.health_check()
                    print_health(health)
                    
                    # Get conversations
                    conversations = await client.get_conversations()
                    print_conversations(conversations)
                    
                    # Get messages for latest conversation
                    if conversations:
                        latest_conv = conversations[0]
                        conv_id = latest_conv["id"]
                        messages = await client.get_messages(conv_id)
                        messages_cache[conv_id] = messages
                        print_recent_messages(conversations, messages_cache)
                    
                    print("🔴 LIVE UPDATES:")
                    print("-" * 80)
                    
                except Exception as e:
                    print(f"❌ Update error: {e}")
                
                await asyncio.sleep(5)  # Update every 5 seconds
        
        # Run periodic updates and streaming concurrently
        update_task = asyncio.create_task(periodic_update())
        stream_task = asyncio.create_task(stream_updates(client))
        
        # Wait for either task to complete (or Ctrl+C)
        await asyncio.gather(update_task, stream_task)
        
    except KeyboardInterrupt:
        print("\\n👋 Goodbye!")
    except Exception as e:
        print(f"❌ Application error: {e}")
    finally:
        await client.stop()

if __name__ == "__main__":
    asyncio.run(main())