// Shaped after what an ESPHome node with two sub-devices answers. Every name, id, address and reading is made up;
// most ids stay above 2^31 because the real ones are uint32.

export const DEVICE_INFO = {
  name: "esphome-node",
  macAddress: "02:00:00:AA:BB:01",
  esphomeVersion: "2026.12.1",
  model: "esp32dev",
  manufacturer: "Espressif",
  friendlyName: "ESPHome Node",
  devicesList: [
    { deviceId: 3000000001, name: "Termometro Esempio A", areaId: 3000000003 },
    { deviceId: 3000000002, name: "Termometro Esempio B", areaId: 0 },
  ],
};

export const ENTITIES = [
  { component: "Sensor", entity: { objectId: "", key: 3000000011, name: "Temperatura Esempio A", unitOfMeasurement: "°C", accuracyDecimals: 2, deviceClass: "temperature", entityCategory: 0, deviceId: 3000000001 } },
  { component: "Sensor", entity: { objectId: "", key: 1000000012, name: "Umidità Esempio A", unitOfMeasurement: "%", accuracyDecimals: 2, deviceClass: "humidity", entityCategory: 0, deviceId: 3000000001 } },
  { component: "Sensor", entity: { objectId: "", key: 3000000013, name: "Livello Batteria Esempio A", unitOfMeasurement: "%", accuracyDecimals: 0, deviceClass: "battery", entityCategory: 2, deviceId: 3000000001 } },
  { component: "Sensor", entity: { objectId: "", key: 3000000014, name: "Tensione Batteria Esempio A", unitOfMeasurement: "V", accuracyDecimals: 3, deviceClass: "voltage", entityCategory: 2, deviceId: 3000000001 } },
  { component: "Sensor", entity: { objectId: "", key: 100000015, name: "Segnale Esempio A", unitOfMeasurement: "dBm", accuracyDecimals: 0, deviceClass: "signal_strength", entityCategory: 2, deviceId: 3000000001 } },
  { component: "Sensor", entity: { objectId: "", key: 3000000016, name: "Temperatura Esempio B", unitOfMeasurement: "°C", accuracyDecimals: 2, deviceClass: "temperature", entityCategory: 0, deviceId: 3000000002 } },
  // Synthetic: on the node itself (no device_id), sharing a key with a sub-device's entity.
  { component: "Switch", entity: { objectId: "", key: 3000000011, name: "Relè Pompa", deviceClass: "" } },
  { component: "Light", entity: { objectId: "", key: 42, name: "Luce Studio", supportedColorModesList: [3] } },
  { component: "Cover", entity: { objectId: "", key: 7, name: "Tapparella" } },
];

export const STATES: [string, Record<string, unknown>][] = [
  ["SensorStateResponse", { key: 3000000011, state: 19.299999237060547, missingState: false, deviceId: 3000000001 }],
  ["SensorStateResponse", { key: 1000000012, state: 45.66999816894531, missingState: false, deviceId: 3000000001 }],
  ["SensorStateResponse", { key: 100000015, state: -50, missingState: false, deviceId: 3000000001 }],
  ["SensorStateResponse", { key: 3000000016, state: null, missingState: true, deviceId: 3000000002 }],
];
