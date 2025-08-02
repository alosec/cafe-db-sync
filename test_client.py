#!/usr/bin/env python3
"""
Non-interactive test of Python terminal client
"""

import asyncio
import aiohttp
import json
import sys
from datetime import datetime

async def test_bridge_client():
    """Test bridge client without capturing terminal"""
    base_url = "http://localhost:3001"
    
    try:
        async with aiohttp.ClientSession() as session:
            # Test health endpoint
            print("Testing health endpoint...")
            async with session.get(f"{base_url}/health") as resp:
                if resp.status == 200:
                    health = await resp.json()
                    print(f"✅ Health: {health}")
                else:
                    print(f"❌ Health check failed: {resp.status}")
                    return
            
            # Test conversations endpoint
            print("Testing conversations endpoint...")
            async with session.get(f"{base_url}/conversations") as resp:
                if resp.status == 200:
                    data = await resp.json()
                    conversations = data.get("conversations", [])
                    print(f"✅ Found {len(conversations)} conversations")
                    
                    if conversations:
                        # Test messages for first conversation
                        conv_id = conversations[0]["id"]
                        print(f"Testing messages for conversation {conv_id[:8]}...")
                        
                        params = {"conversation_id": conv_id}
                        async with session.get(f"{base_url}/messages", params=params) as msg_resp:
                            if msg_resp.status == 200:
                                msg_data = await msg_resp.json()
                                messages = msg_data.get("messages", [])
                                print(f"✅ Found {len(messages)} messages")
                            else:
                                print(f"❌ Messages failed: {msg_resp.status}")
                else:
                    print(f"❌ Conversations failed: {resp.status}")
            
            # Test streaming endpoint (just connect, don't wait)
            print("Testing streaming endpoint...")
            try:
                async with session.get(f"{base_url}/stream") as stream_resp:
                    print(f"✅ Stream connected: {stream_resp.status}")
                    print(f"Content-Type: {stream_resp.headers.get('Content-Type')}")
                    
                    # Read just the first event
                    line_count = 0
                    async for line in stream_resp.content:
                        line = line.decode('utf-8').strip()
                        if line.startswith('data: '):
                            data = json.loads(line[6:])
                            print(f"✅ Received event: {data.get('type')}")
                            line_count += 1
                            if line_count >= 1:  # Just test connection
                                break
            except Exception as e:
                print(f"⚠️ Stream test error: {e}")
                
    except Exception as e:
        print(f"❌ Test failed: {e}")

if __name__ == "__main__":
    print("🧪 Non-interactive bridge client test")
    asyncio.run(test_bridge_client())
    print("🏁 Test complete")