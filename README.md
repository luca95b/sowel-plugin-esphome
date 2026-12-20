# sowel-plugin-esphome

Sowel integration for [ESPHome](https://esphome.io) nodes over the **native API** (TCP 6053,
Noise encryption). Sowel connects to each node as an API client, the way Home Assistant does, and
both can stay connected at once (an ESP32 accepts 5 API clients by default).

## Setup

Nothing to change on the node beyond the `api:` block it already has. In Sowel, set **ESPHome
nodes** to one entry per node, comma-separated:

```
192.0.2.10=<api encryption key>, otherhost.local:6053=<key>, plaintext-node.local
```

The key is the `api: encryption: key:` value of the node's YAML. A fixed IP is safer than a
`.local` name: mDNS rarely crosses into a Docker container.

## What Sowel gets

- One device per ESPHome **sub-device** (`devices:` + `device_id:` in the YAML), and one for the
  entities left on the node itself. Without sub-devices, every entity lands on the node's device.
- One data point per entity, keyed by its name (`Umidità Esempio A` → `umidita_esempio_a`).

| ESPHome entity | Sowel |
| -------------- | ----- |
| `sensor` | number; category from `device_class` (temperature, humidity, battery, voltage, current, power, energy, pressure, illuminance → luminosity, carbon_dioxide → co2, signal_strength → rssi), else generic |
| `binary_sensor` | boolean; motion/occupancy/presence → motion, door → contact_door, window → contact_window, moisture → water_leak, smoke, else generic |
| `text_sensor` | text, generic |
| `switch` | boolean data + on/off order (`toggle_power`) |
| `button` | order (any value presses it) |
| `light` | on/off (`light_state`, `light_toggle`), plus brightness 0–100 % when the light dims |

Other kinds (cover, climate, fan, number, select, lock, …) are skipped with one log line.

## Limits

- Several dimmable lights on one sub-device: Sowel attaches every brightness order to each light
  candidate. Put each light on its own sub-device.
- A device renamed in the YAML keeps its Sowel identity only if its `devices:` `id` is unchanged.

## Development

```bash
npm install
npm test
npm run build
```
