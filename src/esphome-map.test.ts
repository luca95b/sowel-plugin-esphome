import { describe, expect, it } from "vitest";
import { describeEntity, parseNodes, slug, sourceDeviceId, stateValues } from "./esphome-map.js";

const KEY = "BwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwc=";

describe("slug", () => {
  it("strips accents and punctuation", () => {
    expect(slug("Umidità Camera")).toBe("umidita_camera");
    expect(slug("  Temperatura PETG BAMBU! ")).toBe("temperatura_petg_bambu");
  });
});

describe("parseNodes", () => {
  it("keeps the base64 padding of the key", () => {
    expect(parseNodes(`192.168.1.75=${KEY}`)).toEqual({
      nodes: [{ host: "192.168.1.75", port: 6053, encryptionKey: KEY }],
      errors: [],
    });
  });

  it("reads several nodes, ports and plaintext nodes", () => {
    const { nodes, errors } = parseNodes(`a.local:6054=${KEY},\n b.local ; `);
    expect(errors).toEqual([]);
    expect(nodes).toEqual([
      { host: "a.local", port: 6054, encryptionKey: KEY },
      { host: "b.local", port: 6053, encryptionKey: "" },
    ]);
  });

  it("reports bad entries without dropping the good ones", () => {
    const { nodes, errors } = parseNodes(`bad host=x, c.local=short, d.local:99999, e.local=${KEY}`);
    expect(nodes.map((n) => n.host)).toEqual(["e.local"]);
    expect(errors).toHaveLength(3);
  });
});

describe("sourceDeviceId", () => {
  it("is per node and per sub-device", () => {
    expect(sourceDeviceId("02:00:00:AA:BB:01", 0)).toBe("esphome-020000aabb01");
    expect(sourceDeviceId("02:00:00:AA:BB:01", 3593703742)).toBe("esphome-020000aabb01-3593703742");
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
    expect(dim.data.map((d) => d.category)).toEqual(["light_state", "light_brightness"]);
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
