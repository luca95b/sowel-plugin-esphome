/**
 * One ESPHome node (an ESP32/ESP8266 running ESPHome) over the native API.
 *
 *  - On every (re)authorization: DeviceInfo, ListEntities, then SubscribeStates. Discovery is
 *    always complete, so no hydration from Sowel's store is needed.
 *  - One Sowel device per ESPHome sub-device (`devices:` + `device_id:` in the YAML), plus one
 *    for the entities left on the node itself.
 *  - Entities are keyed by (device_id, key): ESPHome hashes the key from the entity name, so two
 *    sub-devices may share a key. The library's own entity layer keys by `key` alone and sends
 *    commands without `device_id` (which the firmware needs to find a sub-device's entity), so
 *    this class talks to the raw Connection and builds the command messages itself.
 */

import {
  describeEntity,
  slug,
  sourceDeviceId,
  stateValues,
  SUPPORTED_KINDS,
  type DataDef,
  type EntityConfig,
  type EntityKind,
  type NodeSetting,
  type OrderDef,
} from "./esphome-map.js";

export interface Logger {
  child(bindings: Record<string, unknown>): Logger;
  info(obj: Record<string, unknown>, msg: string): void;
  warn(obj: Record<string, unknown>, msg: string): void;
  error(obj: Record<string, unknown>, msg: string): void;
  debug(obj: Record<string, unknown>, msg: string): void;
}

export interface DeviceManager {
  upsertFromDiscovery(integrationId: string, source: string, discovered: unknown): void;
  updateDeviceData(integrationId: string, sourceDeviceId: string, payload: Record<string, unknown>): void;
  updateDeviceStatus(integrationId: string, sourceDeviceId: string, status: string): void;
}

/** The subset of the library's Connection this class uses (a fake in tests). */
export interface ApiConnection {
  connected: boolean;
  authorized: boolean;
  on(event: string, listener: (...args: any[]) => void): unknown;
  connect(): void;
  disconnect(): void;
  deviceInfoService(): Promise<Record<string, unknown>>;
  listEntitiesService(): Promise<{ component: string; entity: Record<string, unknown> }[]>;
  subscribeStatesService(): void;
  sendCommandMessage(message: unknown): void;
}

/** Builds a protobuf command message by api.proto name (the library's `pb`, a fake in tests). */
export type MessageFactory = (name: string) => Record<string, (v?: unknown) => void>;

interface Entity {
  kind: EntityKind;
  cfg: EntityConfig;
  base: string;
  sid: string;
}

const SOURCE = "esphome";
const STATE_SUFFIX = "StateResponse";

export class EsphomeNode {
  private readonly logger: Logger;
  private readonly entities = new Map<string, Entity>(); // by `${deviceId}:${key}`
  private readonly sids = new Set<string>();
  private readonly skippedKinds = new Set<string>();
  private conn: ApiConnection | null = null;

  constructor(
    private readonly node: NodeSetting,
    private readonly integrationId: string,
    private readonly deviceManager: DeviceManager,
    logger: Logger,
    private readonly connect: (node: NodeSetting) => ApiConnection,
    private readonly message: MessageFactory,
  ) {
    this.logger = logger.child({ module: "esphome-node", host: node.host });
  }

  get host(): string {
    return this.node.host;
  }

  /** Whether this node discovered the Sowel device `sid` in its current session. */
  owns(sid: string): boolean {
    return this.sids.has(sid);
  }

  isAuthorized(): boolean {
    return !!this.conn?.authorized;
  }

  start(): void {
    const conn = this.connect(this.node);
    this.conn = conn;
    // Without an 'error' listener an EventEmitter throws, which would crash Sowel.
    conn.on("error", (err: unknown) => this.logger.warn({ err }, "ESPHome connection error"));
    conn.on("authorized", () => void this.initialize(conn));
    // stop() already flagged the devices; ignore the event its own disconnect raises.
    conn.on("unauthorized", () => {
      if (conn === this.conn) this.setAllStatus("offline");
    });
    conn.on("message", (type: string, msg: Record<string, unknown>) => this.handleMessage(type, msg));
    conn.connect();
  }

  stop(): void {
    const conn = this.conn;
    this.conn = null;
    this.setAllStatus("offline");
    try {
      conn?.disconnect();
    } catch (err) {
      this.logger.warn({ err }, "ESPHome disconnect failed");
    }
  }

  /** Send the command for a Sowel order. Throws when it cannot be sent. */
  executeOrder(sid: string, orderKey: string, value: unknown): void {
    const conn = this.conn;
    if (!conn?.authorized) throw new Error(`ESPHome node ${this.node.host} is not connected`);
    const entity = [...this.entities.values()].find(
      (e) => e.sid === sid && (e.base === orderKey || (e.kind === "Light" && `${e.base}_brightness` === orderKey)),
    );
    if (!entity) throw new Error(`No ESPHome entity for order ${orderKey} on ${sid}`);
    const { key, deviceId = 0 } = entity.cfg;

    let msg: Record<string, (v?: unknown) => void>;
    switch (entity.kind) {
      case "Switch":
        msg = this.message("SwitchCommandRequest");
        msg.setState(toBool(value));
        break;
      case "Button":
        msg = this.message("ButtonCommandRequest");
        break;
      case "Light":
        msg = this.message("LightCommandRequest");
        if (orderKey === entity.base) {
          msg.setHasState(true);
          msg.setState(toBool(value));
        } else {
          const pct = Number(value);
          if (!Number.isFinite(pct)) throw new Error(`Brightness must be a number, got ${String(value)}`);
          const clamped = Math.min(100, Math.max(0, pct));
          // A dimmer set to 0 % is off; any other level also turns it on.
          msg.setHasState(true);
          msg.setState(clamped > 0);
          if (clamped > 0) {
            msg.setHasBrightness(true);
            msg.setBrightness(clamped / 100);
          }
        }
        break;
      default:
        throw new Error(`ESPHome ${entity.kind} entities accept no order`);
    }
    msg.setKey(key);
    msg.setDeviceId(deviceId);
    conn.sendCommandMessage(msg);
    this.logger.info({ sid, orderKey, value }, "Command sent");
  }

  private async initialize(conn: ApiConnection): Promise<void> {
    try {
      const info = await conn.deviceInfoService();
      const list = await conn.listEntitiesService();
      if (conn !== this.conn) return; // stopped meanwhile
      this.discover(info, list);
      conn.subscribeStatesService();
    } catch (err) {
      this.logger.error({ err }, "ESPHome initialization failed");
    }
  }

  private discover(info: Record<string, unknown>, list: { component: string; entity: Record<string, unknown> }[]): void {
    const mac = String(info.macAddress ?? "");
    if (!mac) throw new Error("ESPHome node reported no MAC address");
    const nodeName = String(info.friendlyName || info.name || this.node.host);
    const subDevices = new Map<number, string>();
    for (const d of (info.devicesList as { deviceId: number; name: string }[] | undefined) ?? []) {
      subDevices.set(d.deviceId, d.name);
    }

    this.entities.clear();
    const byDevice = new Map<string, { label: string; data: DataDef[]; orders: OrderDef[]; used: Set<string> }>();
    for (const { component, entity } of list) {
      if (!SUPPORTED_KINDS.has(component)) {
        if (!this.skippedKinds.has(component)) {
          this.skippedKinds.add(component);
          this.logger.info({ component }, "ESPHome entity kind not supported yet, skipped");
        }
        continue;
      }
      const cfg = entity as unknown as EntityConfig;
      const deviceId = cfg.deviceId ?? 0;
      const sid = sourceDeviceId(mac, deviceId);
      let dev = byDevice.get(sid);
      if (!dev) {
        const label = deviceId ? `${subDevices.get(deviceId) ?? `device ${deviceId}`} · ${nodeName}` : nodeName;
        dev = { label, data: [], orders: [], used: new Set() };
        byDevice.set(sid, dev);
      }
      const kind = component as EntityKind;
      // Two entities slugging alike on one device: the second keeps its ESPHome key to stay unique.
      let base = slug(cfg.name) || `entity_${cfg.key}`;
      if (dev.used.has(base)) base = `${base}_${cfg.key}`;
      dev.used.add(base);
      const { data, orders } = describeEntity(kind, cfg, base);
      dev.data.push(...data);
      dev.orders.push(...orders);
      this.entities.set(`${deviceId}:${cfg.key}`, { kind, cfg, base, sid });
    }

    for (const [sid, dev] of byDevice) {
      this.deviceManager.upsertFromDiscovery(this.integrationId, SOURCE, {
        friendlyName: sid,
        manufacturer: "ESPHome",
        model: dev.label,
        data: dev.data,
        orders: dev.orders,
      });
      this.deviceManager.updateDeviceStatus(this.integrationId, sid, "online");
      this.sids.add(sid);
    }
    this.logger.info({ mac, devices: byDevice.size, entities: this.entities.size }, "ESPHome node discovered");
  }

  private handleMessage(type: string, msg: Record<string, unknown>): void {
    try {
      if (!type.endsWith(STATE_SUFFIX)) return;
      const entity = this.entities.get(`${(msg.deviceId as number | undefined) ?? 0}:${msg.key}`);
      if (!entity || `${entity.kind}${STATE_SUFFIX}` !== type) return;
      const values = stateValues(entity.kind, entity.cfg, entity.base, msg);
      if (Object.keys(values).length > 0) this.deviceManager.updateDeviceData(this.integrationId, entity.sid, values);
    } catch (err) {
      this.logger.error({ err, type }, "ESPHome state handling failed");
    }
  }

  private setAllStatus(status: "online" | "offline"): void {
    for (const sid of this.sids) this.deviceManager.updateDeviceStatus(this.integrationId, sid, status);
  }
}

function toBool(value: unknown): boolean {
  if (typeof value === "boolean") return value;
  if (value === 1 || value === 0) return value === 1;
  const s = String(value).trim().toLowerCase();
  if (s === "true" || s === "on") return true;
  if (s === "false" || s === "off") return false;
  throw new Error(`Not an on/off value: ${String(value)}`);
}
