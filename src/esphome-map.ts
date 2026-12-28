/**
 * ESPHome entity → Sowel data/order mapping, and the plugin's settings parsing. Pure, no I/O.
 *
 * Field names are those of the native API (api.proto) as the library maps them to camelCase,
 * e.g. a ListEntitiesSensorResponse arrives as { key, name, deviceClass, unitOfMeasurement,
 * accuracyDecimals, deviceId, ... } (observed on ESPHome 2026.12.1, where objectId is empty).
 */

export interface DataDef {
  key: string;
  type: "number" | "boolean" | "text";
  category: string;
  unit?: string;
}

export interface OrderDef {
  key: string;
  type: "number" | "boolean";
  category?: string;
  min?: number;
  max?: number;
  unit?: string;
}

/** Entity kinds this version maps; any other component is skipped with one log line. */
export type EntityKind = "Sensor" | "BinarySensor" | "TextSensor" | "Switch" | "Button" | "Light";
export const SUPPORTED_KINDS: ReadonlySet<string> = new Set<EntityKind>([
  "Sensor", "BinarySensor", "TextSensor", "Switch", "Button", "Light",
]);

export interface EntityConfig {
  key: number;
  name: string;
  deviceId?: number;
  deviceClass?: string;
  unitOfMeasurement?: string;
  accuracyDecimals?: number;
  supportedColorModesList?: number[];
}

/** Sensor device_class → Sowel category, only where both sides mean the same thing. */
const SENSOR_CATEGORY: Record<string, string> = {
  temperature: "temperature",
  humidity: "humidity",
  battery: "battery",
  voltage: "voltage",
  current: "current",
  power: "power",
  energy: "energy",
  pressure: "pressure",
  illuminance: "luminosity",
  carbon_dioxide: "co2",
  signal_strength: "rssi",
};

const BINARY_CATEGORY: Record<string, string> = {
  motion: "motion",
  occupancy: "motion",
  presence: "motion",
  door: "contact_door",
  garage_door: "contact_door",
  window: "contact_window",
  moisture: "water_leak",
  smoke: "smoke",
};

/** ESPHome ColorCapability BRIGHTNESS bit: set in every ColorMode that dims (api.proto ColorMode). */
const BRIGHTNESS_CAPABILITY = 2;

export function slug(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

export function lightDims(cfg: EntityConfig): boolean {
  return (cfg.supportedColorModesList ?? []).some((m) => (m & BRIGHTNESS_CAPABILITY) !== 0);
}

/** Data points and orders one entity contributes to its device, keyed by `base`. */
export function describeEntity(kind: EntityKind, cfg: EntityConfig, base: string): { data: DataDef[]; orders: OrderDef[] } {
  const unit = cfg.unitOfMeasurement || undefined;
  switch (kind) {
    case "Sensor":
      return { data: [{ key: base, type: "number", category: SENSOR_CATEGORY[cfg.deviceClass ?? ""] ?? "generic", ...(unit ? { unit } : {}) }], orders: [] };
    case "BinarySensor":
      return { data: [{ key: base, type: "boolean", category: BINARY_CATEGORY[cfg.deviceClass ?? ""] ?? "generic" }], orders: [] };
    case "TextSensor":
      return { data: [{ key: base, type: "text", category: "generic" }], orders: [] };
    case "Switch":
      return {
        data: [{ key: base, type: "boolean", category: "generic" }],
        orders: [{ key: base, type: "boolean", category: "toggle_power" }],
      };
    case "Button":
      return { data: [], orders: [{ key: base, type: "boolean" }] };
    case "Light": {
      const data: DataDef[] = [{ key: base, type: "boolean", category: "on_off_state" }];
      const orders: OrderDef[] = [{ key: base, type: "boolean", category: "toggle_power" }];
      if (lightDims(cfg)) {
        data.push({ key: `${base}_brightness`, type: "number", category: "light_brightness", unit: "%" });
        orders.push({ key: `${base}_brightness`, type: "number", category: "set_brightness", min: 0, max: 100, unit: "%" });
      }
      return { data, orders };
    }
  }
}

/**
 * Sowel values carried by one state message, keyed like describeEntity. Empty when the
 * node has no value yet (missingState, NaN), so a stale reading is never invented.
 */
export function stateValues(kind: EntityKind, cfg: EntityConfig, base: string, state: Record<string, unknown>): Record<string, unknown> {
  if (state.missingState === true) return {};
  switch (kind) {
    case "Sensor": {
      const v = state.state;
      if (typeof v !== "number" || !Number.isFinite(v)) return {};
      // The wire is float32 (20.6 arrives as 20.600000381): round to the node's own precision.
      const d = cfg.accuracyDecimals;
      return { [base]: d !== undefined && d >= 0 ? Number(v.toFixed(d)) : v };
    }
    case "BinarySensor":
    case "Switch":
      return typeof state.state === "boolean" ? { [base]: state.state } : {};
    case "TextSensor":
      return typeof state.state === "string" ? { [base]: state.state } : {};
    case "Button":
      return {};
    case "Light": {
      const out: Record<string, unknown> = {};
      if (typeof state.state === "boolean") out[base] = state.state;
      if (lightDims(cfg) && typeof state.brightness === "number") out[`${base}_brightness`] = Math.round(state.brightness * 100);
      return out;
    }
  }
}

export interface NodeSetting {
  host: string;
  port: number;
  encryptionKey: string;
}

/** How many ESPHome nodes the settings page offers: each slot is three fields. */
export const NODE_SLOTS = 3;
export const DEFAULT_PORT = 6053;

export const slotKeys = (i: number) => ({ host: `node${i}_host`, port: `node${i}_port`, key: `node${i}_key` });

/**
 * Nodes from the numbered setting slots. A slot with no host is unused, whatever its port or
 * key say; a bad slot is reported and skipped without dropping the others.
 */
export function parseNodes(get: (key: string) => string | undefined): { nodes: NodeSetting[]; errors: string[] } {
  const nodes: NodeSetting[] = [];
  const errors: string[] = [];
  for (let i = 1; i <= NODE_SLOTS; i++) {
    const k = slotKeys(i);
    const host = get(k.host)?.trim() ?? "";
    if (!host) continue;
    const portRaw = get(k.port)?.trim() ?? "";
    const encryptionKey = get(k.key)?.trim() ?? "";
    const port = portRaw ? Number(portRaw) : DEFAULT_PORT;
    if (!/^[A-Za-z0-9.-]+$/.test(host)) {
      errors.push(`ESPHome ${i}: invalid host "${host}"`);
      continue;
    }
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      errors.push(`ESPHome ${i}: invalid port "${portRaw}"`);
      continue;
    }
    if (encryptionKey && Buffer.from(encryptionKey, "base64").length !== 32) {
      errors.push(`ESPHome ${i}: the encryption key is not 32 bytes of base64`);
      continue;
    }
    nodes.push({ host, port, encryptionKey });
  }
  return { nodes, errors };
}

/** Stable per node (MAC) and per sub-device (ESPHome device_id, a hash of its YAML id). */
export function sourceDeviceId(mac: string, deviceId: number): string {
  const node = `esphome-${mac.replace(/:/g, "").toLowerCase()}`;
  return deviceId ? `${node}-${deviceId}` : node;
}
