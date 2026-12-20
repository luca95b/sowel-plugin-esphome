/**
 * Sowel plugin: ESPHome over the native API (TCP 6053, Noise encryption).
 *
 * Sowel connects to each configured node as an API client, the way Home Assistant does; both can
 * be connected at once (ESPHome accepts several clients, 5 by default on an ESP32). No change to
 * the node's YAML is needed beyond the `api:` block it already has.
 */

import esphome from "@2colors/esphome-native-api";
import messages from "@2colors/esphome-native-api/lib/utils/messages.js";
import { DEFAULT_PORT, NODE_SLOTS, parseNodes, slotKeys, type NodeSetting } from "./esphome-map.js";
import { EsphomeNode, type ApiConnection, type DeviceManager, type Logger, type MessageFactory } from "./esphome-node.js";

interface SettingsManager {
  get(key: string): string | undefined;
}

interface EventBus {
  emit(event: { type: string; integrationId?: string }): void;
}

interface Device {
  id: string;
  integrationId: string;
  sourceDeviceId: string;
  name: string;
}

interface PluginDeps {
  logger: Logger;
  eventBus: EventBus;
  settingsManager: SettingsManager;
  deviceManager: DeviceManager;
  pluginDir: string;
}

type IntegrationStatus = "connected" | "disconnected" | "not_configured" | "error";

interface IntegrationSettingDef {
  key: string;
  label: string;
  type: "text" | "password" | "number" | "boolean";
  required: boolean;
  placeholder?: string;
  defaultValue?: string;
}

interface IntegrationPlugin {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly icon: string;
  getStatus(): IntegrationStatus;
  isConfigured(): boolean;
  getStatusDetail?(): string | null;
  getSettingsSchema(): IntegrationSettingDef[];
  start(options?: { pollOffset?: number }): Promise<void>;
  stop(): Promise<void>;
  executeOrder(device: Device, orderKey: string, value: unknown): Promise<void>;
}

const INTEGRATION_ID = "esphome";
const SETTINGS_PREFIX = `integration.${INTEGRATION_ID}.`;
const RECONNECT_MS = 30_000;

/** Three fields per node slot; only the first node's host is required. Mirrored in manifest.json. */
export function settingsSchema(): IntegrationSettingDef[] {
  return Array.from({ length: NODE_SLOTS }, (_, n) => {
    const i = n + 1;
    const k = slotKeys(i);
    return [
      { key: k.host, label: `ESPHome ${i}: host or IP`, type: "text", required: i === 1,
        placeholder: i === 1 ? "e.g. 192.0.2.10 or esphome-node.local" : "Leave empty if unused" },
      { key: k.port, label: `ESPHome ${i}: API port`, type: "number", required: false,
        defaultValue: String(DEFAULT_PORT), placeholder: String(DEFAULT_PORT) },
      { key: k.key, label: `ESPHome ${i}: API encryption key`, type: "password", required: false,
        placeholder: "api: encryption: key: from the node's YAML (empty if none)" },
    ] satisfies IntegrationSettingDef[];
  }).flat();
}

const defaultConnect =(node: NodeSetting): ApiConnection =>
  new esphome.Connection({
    host: node.host,
    port: node.port,
    encryptionKey: node.encryptionKey,
    clientInfo: "sowel",
    reconnect: true,
    reconnectInterval: RECONNECT_MS,
  });

const defaultMessage: MessageFactory = (name) => {
  const Ctor = messages.pb[name];
  if (!Ctor) throw new Error(`Unknown ESPHome API message ${name}`);
  return new Ctor();
};

class EsphomePlugin implements IntegrationPlugin {
  readonly id = INTEGRATION_ID;
  readonly name = "ESPHome";
  readonly description = "ESPHome nodes over the native API";
  readonly icon = "Cpu";

  private readonly logger: Logger;
  private readonly eventBus: EventBus;
  private readonly settingsManager: SettingsManager;
  private readonly deviceManager: DeviceManager;
  private nodes: EsphomeNode[] = [];
  private configErrors: string[] = [];
  private started = false;

  constructor(
    deps: PluginDeps,
    private readonly connect: (node: NodeSetting) => ApiConnection = defaultConnect,
    private readonly message: MessageFactory = defaultMessage,
  ) {
    this.logger = deps.logger;
    this.eventBus = deps.eventBus;
    this.settingsManager = deps.settingsManager;
    this.deviceManager = deps.deviceManager;
  }

  getStatus(): IntegrationStatus {
    if (!this.isConfigured()) return "not_configured";
    if (!this.started) return "disconnected";
    if (this.configErrors.length > 0 || this.nodes.length === 0) return "error";
    const up = this.nodes.filter((n) => n.isAuthorized()).length;
    if (up === this.nodes.length) return "connected";
    return up === 0 ? "disconnected" : "error";
  }

  /** Spec 216 (sowel): which node is down or which entry is invalid. */
  getStatusDetail(): string | null {
    if (this.getStatus() === "connected" || !this.started) return null;
    const down = this.nodes.filter((n) => !n.isAuthorized()).map((n) => n.host);
    const parts = [...this.configErrors];
    if (down.length > 0) parts.push(`Not connected: ${down.join(", ")}`);
    return parts.length > 0 ? parts.join(". ") : null;
  }

  isConfigured(): boolean {
    return Array.from({ length: NODE_SLOTS }, (_, i) => this.getSetting(slotKeys(i + 1).host)?.trim()).some(Boolean);
  }

  getSettingsSchema(): IntegrationSettingDef[] {
    return settingsSchema();
  }

  async start(): Promise<void> {
    if (this.started) await this.stop();
    if (!this.isConfigured()) return;

    const { nodes, errors } = parseNodes((key) => this.getSetting(key));
    this.configErrors = errors;
    for (const e of errors) this.logger.warn({}, e);
    this.started = true;

    for (const setting of nodes) {
      const node = new EsphomeNode(setting, INTEGRATION_ID, this.deviceManager, this.logger, this.connect, this.message);
      try {
        node.start();
        this.nodes.push(node);
      } catch (err) {
        this.configErrors.push(`Cannot connect to ${setting.host}`);
        this.logger.error({ err, host: setting.host }, "Failed to start ESPHome node");
      }
    }
    this.logger.info({ nodes: this.nodes.map((n) => n.host) }, "ESPHome plugin started");
  }

  async stop(): Promise<void> {
    for (const node of this.nodes) node.stop();
    this.nodes = [];
    this.configErrors = [];
    this.started = false;
    this.eventBus.emit({ type: "system.integration.disconnected", integrationId: this.id });
    this.logger.info({}, "ESPHome plugin stopped");
  }

  async executeOrder(device: Device, orderKey: string, value: unknown): Promise<void> {
    const node = this.nodes.find((n) => n.owns(device.sourceDeviceId));
    if (!node) throw new Error(`No running ESPHome node for ${device.sourceDeviceId}`);
    node.executeOrder(device.sourceDeviceId, orderKey, value);
  }

  private getSetting(key: string): string | undefined {
    return this.settingsManager.get(`${SETTINGS_PREFIX}${key}`);
  }
}

export function createPlugin(deps: PluginDeps): IntegrationPlugin {
  return new EsphomePlugin(deps);
}

/** For tests: the plugin with a fake connection and message factory. */
export function createPluginForTest(
  deps: PluginDeps,
  connect: (node: NodeSetting) => ApiConnection,
  message: MessageFactory,
): IntegrationPlugin {
  return new EsphomePlugin(deps, connect, message);
}
