// Supported electric vehicle categories
export const VEHICLE_TYPES = [
  { value: "car", label: "Electric car" },
  { value: "two_wheeler", label: "Electric two-wheeler" },
  { value: "three_wheeler", label: "Electric three-wheeler" },
  { value: "other", label: "Other electric vehicle" },
];

// Supported charging connector types
export const CONNECTOR_TYPES = [
  { value: "type1", label: "Type 1" },
  { value: "type2", label: "Type 2" },
  { value: "ccs1", label: "CCS1" },
  { value: "ccs2", label: "CCS2" },
  { value: "chademo", label: "CHAdeMO" },
  { value: "gbt_ac", label: "GB/T AC" },
  { value: "gbt_dc", label: "GB/T DC" },
  { value: "nacs", label: "NACS" },
  { value: "other", label: "Other" },
];

// Generate empty vehicle form
export const createEmptyVehicle = () => ({
  manufacturer: "",
  model: "",
  nickname: "",
  vehicleType: "car",
  batteryCapacityKWh: "",
  connectorTypes: [],
});

// Convert connector identifier into readable label
export const getConnectorLabel = (value) =>
  CONNECTOR_TYPES.find((connector) => connector.value === value)?.label ??
  value;

// Convert vehicle category into readable label
export const getVehicleTypeLabel = (value) =>
  VEHICLE_TYPES.find((vehicle) => vehicle.value === value)?.label ?? value;
