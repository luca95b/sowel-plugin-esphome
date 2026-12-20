// Captured from a real node (ESPHome 2026.12.1, esp32dev, pvvx_mithermometer sub-devices),
// trimmed to two sub-devices. The Switch and Light entities are synthetic, shaped after api.proto.

export const DEVICE_INFO = {
  name: "esphome-luca",
  macAddress: "02:00:00:AA:BB:01",
  esphomeVersion: "2026.12.1",
  model: "esp32dev",
  manufacturer: "Espressif",
  friendlyName: "esphome-Luca",
  devicesList: [
    { deviceId: 3593703742, name: "Termometro Camera", areaId: 2747796874 },
    { deviceId: 2555172971, name: "Termometro PETG BAMBU", areaId: 0 },
  ],
};

export const ENTITIES = [
  { component: "Sensor", entity: { objectId: "", key: 3604043802, name: "Temperatura Camera", unitOfMeasurement: "°C", accuracyDecimals: 2, deviceClass: "temperature", entityCategory: 0, deviceId: 3593703742 } },
  { component: "Sensor", entity: { objectId: "", key: 1920002375, name: "Umidità Camera", unitOfMeasurement: "%", accuracyDecimals: 2, deviceClass: "humidity", entityCategory: 0, deviceId: 3593703742 } },
  { component: "Sensor", entity: { objectId: "", key: 3193873963, name: "Livello Batteria Camera", unitOfMeasurement: "%", accuracyDecimals: 0, deviceClass: "battery", entityCategory: 2, deviceId: 3593703742 } },
  { component: "Sensor", entity: { objectId: "", key: 3667969367, name: "Tensione Batteria Camera", unitOfMeasurement: "V", accuracyDecimals: 3, deviceClass: "voltage", entityCategory: 2, deviceId: 3593703742 } },
  { component: "Sensor", entity: { objectId: "", key: 779728591, name: "Segnale Camera", unitOfMeasurement: "dBm", accuracyDecimals: 0, deviceClass: "signal_strength", entityCategory: 2, deviceId: 3593703742 } },
  { component: "Sensor", entity: { objectId: "", key: 2224189362, name: "Temperatura PETG BAMBU", unitOfMeasurement: "°C", accuracyDecimals: 2, deviceClass: "temperature", entityCategory: 0, deviceId: 2555172971 } },
  // Synthetic: on the node itself (no device_id), sharing a key with a sub-device's entity.
  { component: "Switch", entity: { objectId: "", key: 3604043802, name: "Relè Pompa", deviceClass: "" } },
  { component: "Light", entity: { objectId: "", key: 42, name: "Luce Studio", supportedColorModesList: [3] } },
  { component: "Cover", entity: { objectId: "", key: 7, name: "Tapparella" } },
];

export const STATES: [string, Record<string, unknown>][] = [
  ["SensorStateResponse", { key: 3604043802, state: 20.600000381469727, missingState: false, deviceId: 3593703742 }],
  ["SensorStateResponse", { key: 1920002375, state: 71.66000366210938, missingState: false, deviceId: 3593703742 }],
  ["SensorStateResponse", { key: 779728591, state: -60, missingState: false, deviceId: 3593703742 }],
  ["SensorStateResponse", { key: 2224189362, state: null, missingState: true, deviceId: 2555172971 }],
];
