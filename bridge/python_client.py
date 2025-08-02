#!/usr/bin/env python3
"""
Python client for Cafedelia bridge integration
Demonstrates how to consume real-time updates from TypeScript bridge
"""

import asyncio
import aiohttp
import json
from typing import Dict, List, Any, Optional

class CafedeliaBridgeClient:
    def __init__(self, base_url: str = "http://localhost:3001"):
        self.base_url = base_url
        self.session: Optional[aiohttp.ClientSession] = None
        
    async def __aenter__(self):
        self.session = aiohttp.ClientSession()
        return self
        
    async def __aexit__(self, exc_type, exc_val, exc_tb):
        if self.session:
            await self.session.close()
    
    async def get_conversations(self) -> List[Dict[str, Any]]:
        """Get all conversations from ELIA database"""
        async with self.session.get(f"{self.base_url}/conversations") as resp:
            data = await resp.json()
            return data.get("conversations", [])
    
    async def get_messages(self, conversation_id: str) -> List[Dict[str, Any]]:
        """Get messages for a specific conversation"""
        params = {"conversation_id": conversation_id}
        async with self.session.get(f"{self.base_url}/messages", params=params) as resp:
            data = await resp.json()
            return data.get("messages", [])
    
    async def health_check(self) -> Dict[str, Any]:
        """Check bridge server health"""
        async with self.session.get(f"{self.base_url}/health") as resp:
            return await resp.json()
    
    async def stream_updates(self, callback=None):
        """Stream real-time database updates"""
        try:
            async with self.session.get(f"{self.base_url}/stream") as resp:
                async for line in resp.content:
                    line = line.decode('utf-8').strip()
                    
                    if line.startswith('data: '):
                        try:
                            data = json.loads(line[6:])  # Remove 'data: ' prefix
                            
                            if callback:
                                await callback(data)
                            else:
                                print(f"Bridge update: {data}")
                                
                        except json.JSONDecodeError as e:
                            print(f"Failed to parse SSE data: {e}")
                            
        except Exception as e:
            print(f"Stream error: {e}")


# Example usage and testing
async def example_callback(data: Dict[str, Any]):
    """Example callback for handling real-time updates"""
    update_type = data.get("type")
    
    if update_type == "connected":
        print("✅ Connected to bridge server")
    elif update_type == "database_change":
        change = data.get("change", {})
        operation = change.get("operation")
        table = change.get("table")
        session_id = change.get("sessionId")
        
        print(f"🔄 Database {operation} on {table} for session {session_id}")
        
        # Here you could trigger Textual app updates
        # e.g., refresh message list, update conversation counts, etc.
    else:
        print(f"📨 Unknown update type: {update_type}")


async def main():
    """Example integration showing how to use the bridge client"""
    async with CafedeliaBridgeClient() as client:
        # Health check
        health = await client.health_check()
        print(f"Bridge health: {health}")
        
        # Get conversations
        conversations = await client.get_conversations()
        print(f"Found {len(conversations)} conversations")
        
        if conversations:
            # Get messages for first conversation
            conv_id = conversations[0]["id"]
            messages = await client.get_messages(conv_id)
            print(f"Conversation {conv_id} has {len(messages)} messages")
        
        # Start streaming (this will run indefinitely)
        print("Starting real-time stream...")
        await client.stream_updates(example_callback)


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        print("\nStopped by user")