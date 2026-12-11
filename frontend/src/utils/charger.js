// Supported charger connector types
export const CONNECTORS = {
  type1: "Type 1",
  type2: "Type 2",
  ccs1: "CCS 1",
  ccs2: "CCS 2",
  chademo: "CHAdeMO",
  gbt_ac: "GB/T AC",
  gbt_dc: "GB/T DC",
  nacs: "NACS",
  other: "Other",
};

// Charger application status labels
export const STATUS_LABELS = {
  draft: "Draft",
  pending_review: "Pending review",
  approved: "Approved",
  rejected: "Rejected",
  suspended: "Suspended",
};

// Charger availability labels
export const AVAILABILITY_LABELS = {
  offline: "Offline",
  available: "Available",
  occupied: "Occupied",
  maintenance: "Maintenance",
};

// Required verification evidence
export const EVIDENCE_LABELS = {
  charger: "Charging equipment",
  connector: "Charging connector",
  meter: "Energy meter",
  installation: "Installation area",
  safety_document: "Electrical safety document",
};

export const DAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];

// Convert stored paise into a display price
export const formatChargerPrice = (paise) => `₹${(paise / 100).toFixed(2)}/kWh`;

// Generate editable charger form
export const createChargerForm = (charger = null) => ({
  name: charger?.name ?? "",
  description: charger?.description ?? "",
  chargingType: charger?.chargingType ?? "ac",
  connectorTypes: [...(charger?.connectorTypes ?? [])],

  powerKW: String(charger?.powerKW ?? ""),

  price: charger ? (charger.pricePerKWhPaise / 100).toFixed(2) : "",

  address: {
    addressLine1: charger?.address?.addressLine1 ?? "",
    addressLine2: charger?.address?.addressLine2 ?? "",
    city: charger?.address?.city ?? "",
    state: charger?.address?.state ?? "",
    postalCode: charger?.address?.postalCode ?? "",
    country: "India",
  },

  landmark: charger?.landmark ?? "",
  accessInstructions: charger?.accessInstructions ?? "",
  confirmsSafeAccess: charger?.confirmsSafeAccess ?? false,

  configurationEnabled: Boolean(charger?.configuration),

  configuration: {
    equipment: {
      manufacturer: charger?.configuration?.equipment?.manufacturer ?? "",

      model: charger?.configuration?.equipment?.model ?? "",
    },

    metering: {
      type: charger?.configuration?.metering?.type ?? "not_configured",
    },

    safety: {
      acceptsElectricalSafetyRequirements:
        charger?.configuration?.safety?.acceptsElectricalSafetyRequirements ??
        false,

      confirmsEquipmentCondition:
        charger?.configuration?.safety?.confirmsEquipmentCondition ?? false,

      agreesToProvideEvidence:
        charger?.configuration?.safety?.agreesToProvideEvidence ?? false,
    },

    timeZone: "Asia/Kolkata",

    operatingHours:
      charger?.configuration?.operatingHours?.map((slot) => ({ ...slot })) ??
      [],
  },
});

// Convert form into backend-compatible request data
export const normalizeChargerForm = (form) => {
  const power = Number(form.powerKW);

  if (!Number.isFinite(power) || power < 0.1 || power > 500) {
    throw new Error("Enter charging power from 0.1 to 500 kW.");
  }

  // Convert rupees to integer paise without decimal rounding errors
  const price = form.price.trim();

  if (!/^\d+(?:\.\d{1,2})?$/.test(price)) {
    throw new Error("Enter a valid charging price.");
  }

  const [rupees, fraction = ""] = price.split(".");

  const paise = Number(rupees) * 100 + Number(fraction.padEnd(2, "0"));

  if (!Number.isSafeInteger(paise) || paise < 1 || paise > 10000) {
    throw new Error("Charging price must be ₹0.01 to ₹100 per kWh.");
  }

  if (form.connectorTypes.length === 0) {
    throw new Error("Select at least one charging connector.");
  }

  const result = {
    name: form.name.trim(),
    description: form.description.trim(),
    chargingType: form.chargingType,
    connectorTypes: [...form.connectorTypes],
    powerKW: power,
    pricePerKWhPaise: paise,

    address: Object.fromEntries(
      Object.entries(form.address).map(([key, value]) => [key, value.trim()]),
    ),

    landmark: form.landmark.trim(),
    accessInstructions: form.accessInstructions.trim(),
    confirmsSafeAccess: form.confirmsSafeAccess,
  };

  if (form.configurationEnabled) {
    result.configuration = {
      ...form.configuration,

      equipment: {
        manufacturer: form.configuration.equipment.manufacturer.trim(),

        model: form.configuration.equipment.model.trim(),
      },
    };
  }

  return result;
};

// Send only fields that actually changed
export const getChargerChanges = (form, charger) => {
  const next = normalizeChargerForm(form);

  if (!charger) {
    return next;
  }

  const previous = normalizeChargerForm(createChargerForm(charger));

  return Object.fromEntries(
    Object.entries(next).filter(
      ([key, value]) => JSON.stringify(value) !== JSON.stringify(previous[key]),
    ),
  );
};
