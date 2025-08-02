// Transform parsed data to Elia database format
import { transformToElia } from '../../elia/transform.js';

export function toElia(messages: any[], sessionId: string, sessionPath: string) {
  console.log(`Converting ${messages.length} messages to ELIA format for session: ${sessionId}`);
  
  const result = transformToElia(messages, sessionId, sessionPath);
  
  if (result.errors.length > 0) {
    console.warn(`ELIA transformation warnings for ${sessionId}:`, result.errors);
  }
  
  console.log(`ELIA conversion complete: ${result.messages.length} messages, ${result.errors.length} errors`);
  return result;
}