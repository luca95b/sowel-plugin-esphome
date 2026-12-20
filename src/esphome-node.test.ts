import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
import { DEVICE_INFO, ENTITIES, STATES } from "./__fixtures__/esphome-luca.js";
import { EsphomeNode, type ApiConnection, type Logger } from "./esphome-node.js";

const CAMERA = "esphome-020000aabb01-3593703742";
const PETG = "esphome-020000aabb01-2555172971";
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
  const node = new EsphomeNode({ host: "192.168.1.75", port: 6053, encryptionKey: "" }, "esphome", dm, makeLogger(), () => conn, fakeMessage);
  node.start();
  await conn.authorize();
  return { conn, dm, node };
}

describe("EsphomeNode discovery", () => {
  it("creates one device per sub-device plus one for the node's own entities", async () => {
    const { dm, conn } = await setup();
    const devices = dm.upsertFromDiscovery.mock.calls.map((c) => c[2] as { friendlyName: string; model: string; data: { key: string; category: string }[] });
    expect(devices.map((d) => d.friendlyName)).toEqual([CAMERA, PETG, NODE]);
    expect(devices[0].model).toBe("Termometro Camera · esphome-Luca");
    expect(devices[0].data.map((d) => [d.key, d.category])).toEqual([
      ["temperatura_camera", "temperature"],
      ["umidita_camera", "humidity"],
      ["livello_batteria_camera", "battery"],
      ["tensione_batteria_camera", "voltage"],
      ["segnale_camera", "rssi"],
    ]);
    expect(conn.subscribeStatesService).toHaveBeenCalledOnce();
    expect(dm.updateDeviceStatus).toHaveBeenCalledWith("esphome", CAMERA, "online");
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
    conn.emit("message", "SwitchStateResponse", { key: 3604043802, state: true });
    expect(dm.updateDeviceData.mock.calls).toEqual([
      ["esphome", CAMERA, { temperatura_camera: 20.6 }],
      ["esphome", CAMERA, { umidita_camera: 71.66 }],
      ["esphome", CAMERA, { segnale_camera: -60 }],
      ["esphome", NODE, { rele_pompa: true }],
    ]);
  });

  it("marks every device offline when the connection drops", async () => {
    const { conn, dm } = await setup();
    dm.updateDeviceStatus.mockClear();
    conn.emit("unauthorized");
    expect(dm.updateDeviceStatus.mock.calls.map((c) => c[1])).toEqual([CAMERA, PETG, NODE]);
    expect(dm.updateDeviceStatus.mock.calls.every((c) => c[2] === "offline")).toBe(true);
  });
});

describe("EsphomeNode orders", () => {
  it("sends a switch command with the entity's device_id", async () => {
    const { conn, node } = await setup();
    node.executeOrder(NODE, "rele_pompa", "ON");
    expect(conn.sent).toEqual([{ $type: "SwitchCommandRequest", State: true, Key: 3604043802, DeviceId: 0 }]);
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
    expect(() => node.executeOrder(CAMERA, "temperatura_camera", 1)).toThrow(/accept no order/);
    expect(() => node.executeOrder(NODE, "rele_pompa", "maybe")).toThrow(/on\/off/);
    conn.authorized = false;
    expect(() => node.executeOrder(NODE, "rele_pompa", true)).toThrow(/not connected/);
    expect(conn.sent).toEqual([]);
  });
});
