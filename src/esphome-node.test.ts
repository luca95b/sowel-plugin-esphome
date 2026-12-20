import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
import { DEVICE_INFO, ENTITIES, STATES } from "./__fixtures__/esphome-node.js";
import { EsphomeNode, type ApiConnection, type Logger } from "./esphome-node.js";

const SENSOR_A = "esphome-020000aabb01-3000000001";
const SENSOR_B = "esphome-020000aabb01-3000000002";
const NODE = "esphome-020000aabb01";

function makeLogger(): Logger {
  const l = { child: () => l, info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() };
  return l as unknown as Logger;
}

class FakeConnection extends EventEmitter implements ApiConnection {
  connected = false;
  authorized = false;
  sent: unknown[] = [];
  connect = vi.fn();
  disconnect = vi.fn();
  subscribeStatesService = vi.fn();
  deviceInfoService = vi.fn(async () => DEVICE_INFO as Record<string, unknown>);
  listEntitiesService = vi.fn(async () => ENTITIES as { component: string; entity: Record<string, unknown> }[]);
  sendCommandMessage(m: unknown) {
    this.sent.push(m);
  }
  async authorize() {
    this.connected = this.authorized = true;
    this.emit("authorized");
    await new Promise((r) => setTimeout(r, 0));
  }
}

/** A protobuf message stand-in recording every setter call. */
function fakeMessage(name: string) {
  const fields: Record<string, unknown> = { $type: name };
  return new Proxy(fields, {
    get: (t, prop: string) => (prop in t ? t[prop] : (v: unknown) => void (t[prop.replace(/^set/, "")] = v)),
  }) as unknown as Record<string, (v?: unknown) => void>;
}

async function setup() {
  const conn = new FakeConnection();
  const dm = { upsertFromDiscovery: vi.fn(), updateDeviceData: vi.fn(), updateDeviceStatus: vi.fn() };
  const node = new EsphomeNode({ host: "192.0.2.10", port: 6053, encryptionKey: "" }, "esphome", dm, makeLogger(), () => conn, fakeMessage);
  node.start();
  await conn.authorize();
  return { conn, dm, node };
}

describe("EsphomeNode discovery", () => {
  it("creates one device per sub-device plus one for the node's own entities", async () => {
    const { dm, conn } = await setup();
    const devices = dm.upsertFromDiscovery.mock.calls.map((c) => c[2] as { friendlyName: string; model: string; data: { key: string; category: string }[] });
    expect(devices.map((d) => d.friendlyName)).toEqual([SENSOR_A, SENSOR_B, NODE]);
    expect(devices[0].model).toBe("Termometro Esempio A · ESPHome Node");
    expect(devices[0].data.map((d) => [d.key, d.category])).toEqual([
      ["temperatura_esempio_a", "temperature"],
      ["umidita_esempio_a", "humidity"],
      ["livello_batteria_esempio_a", "battery"],
      ["tensione_batteria_esempio_a", "voltage"],
      ["segnale_esempio_a", "rssi"],
    ]);
    expect(conn.subscribeStatesService).toHaveBeenCalledOnce();
    expect(dm.updateDeviceStatus).toHaveBeenCalledWith("esphome", SENSOR_A, "online");
  });

  it("skips entity kinds it does not map", async () => {
    const { dm } = await setup();
    const node = dm.upsertFromDiscovery.mock.calls[2][2] as { data: { key: string }[] };
    expect(node.data.map((d) => d.key)).not.toContain("tapparella");
  });
});

describe("EsphomeNode states", () => {
  it("routes states by (device_id, key) even when keys collide", async () => {
    const { conn, dm } = await setup();
    for (const [type, msg] of STATES) conn.emit("message", type, msg);
    conn.emit("message", "SwitchStateResponse", { key: 3000000011, state: true });
    expect(dm.updateDeviceData.mock.calls).toEqual([
      ["esphome", SENSOR_A, { temperatura_esempio_a: 19.3 }],
      ["esphome", SENSOR_A, { umidita_esempio_a: 45.67 }],
      ["esphome", SENSOR_A, { segnale_esempio_a: -50 }],
      ["esphome", NODE, { rele_pompa: true }],
    ]);
  });

  it("marks every device offline when the connection drops", async () => {
    const { conn, dm } = await setup();
    dm.updateDeviceStatus.mockClear();
    conn.emit("unauthorized");
    expect(dm.updateDeviceStatus.mock.calls.map((c) => c[1])).toEqual([SENSOR_A, SENSOR_B, NODE]);
    expect(dm.updateDeviceStatus.mock.calls.every((c) => c[2] === "offline")).toBe(true);
  });
});

describe("EsphomeNode orders", () => {
  it("sends a switch command with the entity's device_id", async () => {
    const { conn, node } = await setup();
    node.executeOrder(NODE, "rele_pompa", "ON");
    expect(conn.sent).toEqual([{ $type: "SwitchCommandRequest", State: true, Key: 3000000011, DeviceId: 0 }]);
  });

  it("turns a light on at a brightness, and off at 0 %", async () => {
    const { conn, node } = await setup();
    node.executeOrder(NODE, "luce_studio_brightness", 40);
    node.executeOrder(NODE, "luce_studio_brightness", 0);
    expect(conn.sent).toEqual([
      { $type: "LightCommandRequest", HasState: true, State: true, HasBrightness: true, Brightness: 0.4, Key: 42, DeviceId: 0 },
      { $type: "LightCommandRequest", HasState: true, State: false, Key: 42, DeviceId: 0 },
    ]);
  });

  it("refuses an order on a read-only entity or while disconnected", async () => {
    const { conn, node } = await setup();
    expect(() => node.executeOrder(SENSOR_A, "temperatura_esempio_a", 1)).toThrow(/accept no order/);
    expect(() => node.executeOrder(NODE, "rele_pompa", "maybe")).toThrow(/on\/off/);
    conn.authorized = false;
    expect(() => node.executeOrder(NODE, "rele_pompa", true)).toThrow(/not connected/);
    expect(conn.sent).toEqual([]);
  });
});
