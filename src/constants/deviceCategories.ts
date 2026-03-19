// Predefined device categories organized by group
export const CATEGORY_GROUPS = {
  "Wireless Modules": [
    "WiFi Module",
    "BLE Module",
    "Zigbee Module",
    "LoRa Module",
    "NFC Module",
    "RFID Module",
    "Z-Wave Module",
    "Thread Module",
  ],
  "Radio & SDR": [
    "SDR Radio",
    "RF Transceiver",
    "BLE Scanner",
    "WiFi Analyzer",
  ],
  "Microcontrollers": [
    "MCU Board",
    "Arduino",
    "ESP32",
    "ESP8266",
    "Raspberry Pi",
    "STM32",
    "PIC",
    "AVR",
  ],
  "Sensors": [
    "Temperature Sensor",
    "Humidity Sensor",
    "Motion Sensor",
    "Proximity Sensor",
    "Light Sensor",
    "Pressure Sensor",
    "Gas Sensor",
    "IMU Sensor",
    "GPS Module",
  ],
  "Actuators": [
    "Motor Controller",
    "Servo Motor",
    "Stepper Motor",
    "Relay Module",
    "Solenoid",
  ],
  "Power": [
    "Power Supply",
    "Battery Module",
    "Voltage Regulator",
    "Solar Panel",
    "PoE Module",
  ],
  "Displays & Interface": [
    "LCD Display",
    "OLED Display",
    "E-Ink Display",
    "LED Matrix",
    "Touchscreen",
  ],
  "Storage & Memory": [
    "Flash Memory",
    "EEPROM",
    "SD Card Module",
  ],
  "Communication": [
    "USB Interface",
    "Ethernet Module",
    "CAN Bus Module",
    "RS-485 Module",
    "I2C Hub",
    "SPI Interface",
  ],
  "Audio": [
    "Microphone Module",
    "Speaker Module",
    "Audio Codec",
  ],
  "Camera & Vision": [
    "Camera Module",
    "IR Camera",
    "Thermal Camera",
  ],
  "Security": [
    "Crypto Module",
    "Secure Element",
    "TPM Module",
  ],
  "Other": [
    "Development Kit",
    "Breakout Board",
    "Programmer",
    "Debug Probe",
  ],
};

// Flat list of all predefined categories
export const PREDEFINED_CATEGORIES: string[] = Object.values(CATEGORY_GROUPS).flat();

// Get all group names
export const CATEGORY_GROUP_NAMES = Object.keys(CATEGORY_GROUPS) as (keyof typeof CATEGORY_GROUPS)[];
