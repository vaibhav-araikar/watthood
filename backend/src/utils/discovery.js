// Validate bounded discovery queries without accepting MongoDB operators.
const connectors = new Set(["type1", "type2", "ccs1", "ccs2", "chademo", "gbt_ac", "gbt_dc", "nacs", "other"]);
export function parseDiscoveryQuery(query) {
  const allowed = new Set(["lat", "lng", "radiusKm", "connector", "chargingType", "minPowerKW", "maxPricePaise", "limit"]);
  const invalid = () => { throw Object.assign(new Error("Invalid discovery query"), { status: 400 }); };
  for (const [key, value] of Object.entries(query)) {
    if (!allowed.has(key) || typeof value !== "string") invalid();
  }
  const number = (key, min, max, fallback, integer = false) => {
    const raw = query[key];
    if (raw === undefined && fallback !== undefined) return fallback;
    if (typeof raw !== "string" || !/^-?\d+(?:\.\d+)?$/.test(raw)) invalid();
    const value = Number(raw);
    if (!Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value))) invalid();
    return value;
  };
  if (query.connector !== undefined && !connectors.has(query.connector)) invalid();
  if (query.chargingType !== undefined && !["ac", "dc"].includes(query.chargingType)) invalid();
  return { lat: number("lat", -90, 90), lng: number("lng", -180, 180), radiusKm: number("radiusKm", 1, 50, 10), limit: number("limit", 1, 50, 20, true), connector: query.connector, chargingType: query.chargingType, minPowerKW: number("minPowerKW", 0.1, 500, 0.1), maxPricePaise: number("maxPricePaise", 1, 10000, 10000, true) };
}

// Reuse the existing fixed installation 2dsphere index.
export function buildDiscoveryPipeline(options) {
  const filter = { status: "approved", archivedAt: null, availabilityStatus: "available", locationVerified: true, locationVerifiedAt: { $type: "date" }, locationConfirmedAt: { $type: "date" }, confirmsSafeAccess: true, powerKW: { $gte: options.minPowerKW }, pricePerKWhPaise: { $lte: options.maxPricePaise } };
  if (options.connector) filter.connectorTypes = options.connector;
  if (options.chargingType) filter.chargingType = options.chargingType;
  return [
    { $geoNear: { near: { type: "Point", coordinates: [options.lng, options.lat] }, key: "location", distanceField: "distanceMeters", maxDistance: options.radiusKm * 1000, spherical: true, query: filter } },
    { $lookup: { from: "hosts", localField: "hostId", foreignField: "_id", as: "host" } },
    { $unwind: "$host" },
    { $match: { "host.status": "approved" } },
    { $lookup: { from: "users", localField: "host.userId", foreignField: "_id", as: "owner" } },
    { $unwind: "$owner" },
    { $match: { "owner.accountStatus": "active", "owner.role": "verified_host", "owner.emailVerifiedAt": { $type: "date" } } },
    { $limit: options.limit },
    // Explicit public projection: never send private address, host data or evidence.
    { $project: { _id: 1, chargingType: 1, connectorTypes: 1, powerKW: 1, pricePerKWhPaise: 1, currency: 1, availabilityStatus: 1, city: "$address.city", approximateLocation: { latitude: { $round: [{ $arrayElemAt: ["$location.coordinates", 1] }, 2] }, longitude: { $round: [{ $arrayElemAt: ["$location.coordinates", 0] }, 2] } }, distanceBandKm: { $multiply: [{ $ceil: { $divide: ["$distanceMeters", 1000] } }, 1] }, bookingEnabled: { $literal: false } } }
  ];
}
