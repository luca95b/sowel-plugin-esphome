// Minimal typings for the parts of @2colors/esphome-native-api (CommonJS, untyped) this plugin uses.

declare module "@2colors/esphome-native-api" {
  import { EventEmitter } from "node:events";

  export interface ConnectionOptions {
    host: string;
    port?: number;
    encryptionKey?: string;
    clientInfo?: string;
    reconnect?: boolean;
    reconnectInterval?: number;
  }

  export class Connection extends EventEmitter {
    constructor(options: ConnectionOptions);
    connected: boolean;
    authorized: boolean;
    connect(): void;
    disconnect(): void;
    deviceInfoService(): Promise<Record<string, unknown>>;
    listEntitiesService(): Promise<{ component: string; entity: Record<string, unknown> }[]>;
    subscribeStatesService(): void;
    sendCommandMessage(message: unknown): void;
  }

  const lib: { Connection: typeof Connection };
  export default lib;
}

declare module "@2colors/esphome-native-api/lib/utils/messages.js" {
  // Generated google-protobuf classes, one per api.proto message.
  const messages: { pb: Record<string, new () => Record<string, (v?: unknown) => void>> };
  export default messages;
}
