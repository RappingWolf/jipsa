export interface ProviderIdentity {
  id: string;
  cwd?: string;
  title?: string;
  source: string;
  foreground: boolean;
}
export interface IdentityBridge {
  args: string[];
  env?: Record<string, string>;
  close(): Promise<void>;
}
export { conversationId } from "../contracts";
