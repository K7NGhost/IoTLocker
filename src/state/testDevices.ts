import type { DeviceSummary } from "../models/DeviceSummary";

export const testDevices: DeviceSummary[] = [
  {
    id: "test-hm13",
    name: "HM-13 Bluetooth Module",
    manufacturer: "HM Soft",
    modelNumber: "HM-13",
    tags: ["__icon:Bluetooth", "BLE", "low-power", "2.4GHz", "UART"],
    isFavorite: false,
    description:
      "BLE 5.0 module with ultra-low power consumption. Supports both master and slave modes.",
    createdAt: "2024-01-15",
    updatedAt: "2024-01-15",
  },
  {
    id: "test-esp32",
    name: "ESP32 Dev Board",
    manufacturer: "Espressif",
    modelNumber: "ESP32",
    tags: ["__icon:WiFi", "WiFi", "BLE", "dual-core", "XTensa"],
    isFavorite: true,
    description:
      "Powerful WiFi + BLE microcontroller ideal for IoT, sensors, and embedded systems.",
    createdAt: "2024-01-05",
    updatedAt: "2024-01-05",
  },
  {
    id: "test-neo6m",
    name: "Neo-6M GPS Module",
    manufacturer: "u-blox",
    modelNumber: "NEO-6M",
    tags: ["__icon:GPS", "GPS", "UART", "navigation", "tracking"],
    isFavorite: false,
    description:
      "High-performance GPS receiver with -161 dBm tracking sensitivity and fast time-to-first-fix.",
    createdAt: "2024-01-20",
    updatedAt: "2024-01-20",
  },
  {
    id: "test-dht22",
    name: "DHT22 Temperature Sensor",
    manufacturer: "Aosong",
    modelNumber: "DHT22",
    tags: ["__icon:Sensors", "temperature", "humidity", "digital", "1-wire"],
    isFavorite: false,
    description:
      "Digital temperature and humidity sensor with high precision and long-term stability.",
    createdAt: "2024-01-18",
    updatedAt: "2024-01-18",
  },
  {
    id: "test-bmp280",
    name: "BMP280 Pressure Sensor",
    manufacturer: "Bosch",
    modelNumber: "BMP280",
    tags: ["__icon:Sensors", "pressure", "altitude", "I2C", "SPI"],
    isFavorite: false,
    description:
      "Absolute barometric pressure sensor for altitude tracking and weather monitoring.",
    createdAt: "2024-01-12",
    updatedAt: "2024-01-12",
  },
];
