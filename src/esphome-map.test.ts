import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { describeEntity, parseNodes, slug, sourceDeviceId, stateValues } from "./esphome-map.js";

const KEY = "BwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwc=";

describe("slug", () => {
  it("strips accents and punctuation", () => {
    expect(slug("Umidità Esempio A")).toBe("umidita_esempio_a");
    expect(slug("  Temperatura Esempio B! ")).toBe("temperatura_esempio_b");
  });
});

describe("parseNodes", () => {
  const from = (values: Record<string, string>) => parseNodes((k) => values[k]);

  it("reads a slot, defaulting the port", () => {
    expect(from({ node1_host: " 192.0.2.10 ", node1_key: KEY })).toEqual({
      nodes: [{ host: "192.0.2.10", port: 6053, encryptionKey: KEY }],
      errors: [],
    });
  });

  it("reads every filled slot and ignores a slot with no host", () => {
    const { nodes, errors } = from({ node1_host: "a.local", node1_port: "6054", node1_key: KEY, node2_port: "6053", node3_host: "c.local" });
    expect(errors).toEqual([]);
    expect(nodes).toEqual([
      { host: "a.local", port: 6054, encryptionKey: KEY },
      { host: "c.local", port: 6053, encryptionKey: "" },
    ]);
  });

  it("reports bad slots without dropping the good ones", () => {
    const { nodes, errors } = from({ node1_host: "bad host", node2_host: "b.local", node2_port: "99999", node3_host: "c.local", node3_key: "short" });
    expect(nodes).toEqual([]);
    expect(errors).toEqual([
      'ESPHome 1: invalid host "bad host"',
      'ESPHome 2: invalid port "99999"',
      "ESPHome 3: the encryption key is not 32 bytes of base64",
    ]);
    expect(from({ node1_host: "x", node2_host: "e.local", node2_key: KEY }).nodes.map((n) => n.host)).toEqual(["x", "e.local"]);
  });
});

describe("sourceDeviceId", () => {
  it("is per node and per sub-device", () => {
    expect(sourceDeviceId("02:00:00:AA:BB:01", 0)).toBe("esphome-020000aabb01");
    expect(sourceDeviceId("02:00:00:AA:BB:01", 3000000001)).toBe("esphome-020000aabb01-3000000001");
  });
});

describe("describeEntity", () => {
  it("maps sensor device classes to Sowel categories", () => {
    const d = (deviceClass: string, unit = "") =>
      describeEntity("Sensor", { key: 1, name: "x", deviceClass, unitOfMeasurement: unit }, "x").data[0];
    expect(d("temperature", "°C")).toEqual({ key: "x", type: "number", category: "temperature", unit: "°C" });
    expect(d("signal_strength", "dBm").category).toBe("rssi");
    expect(d("battery", "%").category).toBe("battery");
    expect(d("something_new").category).toBe("generic");
  });

  it("gives a switch an on/off order Sowel binds as a switch", () => {
    expect(describeEntity("Switch", { key: 1, name: "x" }, "pump").orders).toEqual([
      { key: "pump", type: "boolean", category: "toggle_power" },
    ]);
  });

  it("adds brightness only to a dimmable light", () => {
    expect(describeEntity("Light", { key: 1, name: "x", supportedColorModesList: [1] }, "l").orders).toHaveLength(1);
    const dim = describeEntity("Light", { key: 1, name: "x", supportedColorModesList: [3] }, "l");
    expect(dim.orders.map((o) => o.key)).toEqual(["l", "l_brightness"]);
    expect(dim.data.map((d) => d.category)).toEqual(["on_off_state", "light_brightness"]);
  });
});

describe("stateValues", () => {
  const sensor = { key: 1, name: "t", accuracyDecimals: 2 };

  it("rounds float32 readings to the node's precision", () => {
    expect(stateValues("Sensor", sensor, "t", { state: 20.600000381469727 })).toEqual({ t: 20.6 });
  });

  it("invents nothing for a missing or NaN reading", () => {
    expect(stateValues("Sensor", sensor, "t", { state: null, missingState: true })).toEqual({});
    expect(stateValues("Sensor", sensor, "t", { state: Number.NaN })).toEqual({});
  });

  it("reports light brightness in percent", () => {
    const light = { key: 1, name: "l", supportedColorModesList: [3] };
    expect(stateValues("Light", light, "l", { state: true, brightness: 0.5 })).toEqual({ l: true, l_brightness: 50 });
  });
});

describe("settings schema", () => {
  it("matches manifest.json, so the store and the running plugin show the same fields", async () => {
    const { settingsSchema } = await import("./index.js");
    const manifest = JSON.parse(readFileSync(new URL("../manifest.json", import.meta.url), "utf8"));
    expect(manifest.settings).toEqual(settingsSchema());
    expect(settingsSchema().map((s) => s.key)).toEqual([
      "node1_host", "node1_port", "node1_key", "node2_host", "node2_port", "node2_key", "node3_host", "node3_port", "node3_key",
    ]);
  });
});
