import { contactFreeAddress } from "./bookingLocation.js";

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

// Shared eligibility for nearby search and direct details.
export function discoveryEligibility() {
  return { status: "approved", archivedAt: null, availabilityStatus: "available", locationVerified: true, locationVerifiedAt: { $type: "date" }, locationConfirmedAt: { $type: "date" }, confirmsSafeAccess: true, "location.type": "Point", "location.coordinates.0": { $type: "number", $gte: -180, $lte: 180 }, "location.coordinates.1": { $type: "number", $gte: -90, $lte: 90 } };
}
function activeOwnerStages() {
  return [
    // A location edit requires a new verification before either public read.
    { $match: { $expr: { $gte: ["$locationVerifiedAt", "$locationConfirmedAt"] } } },
    { $lookup: { from: "hosts", localField: "hostId", foreignField: "_id", as: "host" } },
    { $unwind: "$host" },
    { $match: { "host.status": "approved" } },
    { $lookup: { from: "users", localField: "host.userId", foreignField: "_id", as: "owner" } },
    { $unwind: "$owner" },
    { $match: { "owner.accountStatus": "active", "owner.role": "verified_host", "owner.emailVerifiedAt": { $type: "date" } } },
  ];
}
function coarseLocation() {
  return { latitude: { $round: [{ $arrayElemAt: ["$location.coordinates", 1] }, 2] }, longitude: { $round: [{ $arrayElemAt: ["$location.coordinates", 0] }, 2] } };
}
function publicFields() {
  return { _id: 1, chargingType: 1, connectorTypes: 1, powerKW: 1, pricePerKWhPaise: 1, currency: 1, availabilityStatus: 1, city: "$address.city", approximateLocation: coarseLocation(), bookingEnabled: { $literal: false } };
}
// Exact coordinates are used only for a conservative indexed candidate search.
// Membership, ordering and reported distance use the same public grid location.
export function buildDiscoveryPipeline(options) {
  const filter = { ...discoveryEligibility(), powerKW: { $gte: options.minPowerKW }, pricePerKWhPaise: { $lte: options.maxPricePaise } };
  if (options.connector) filter.connectorTypes = options.connector;
  if (options.chargingType) filter.chargingType = options.chargingType;
  const rad = Math.PI / 180;
  const lat = options.lat * rad;
  const lng = options.lng * rad;
  const lat2 = { $degreesToRadians: "$publicLocation.latitude" };
  const lng2 = { $degreesToRadians: "$publicLocation.longitude" };
  const cosAngle = { $add: [ { $multiply: [Math.sin(lat), { $sin: lat2 }] }, { $multiply: [Math.cos(lat), { $cos: lat2 }, { $cos: { $subtract: [lng2, lng] } }] } ] };
  return [
    { $geoNear: { near: { type: "Point", coordinates: [options.lng, options.lat] }, key: "location", distanceField: "candidateDistance", maxDistance: options.radiusKm * 1000 + 2000, spherical: true, query: filter } },
    { $set: { publicLocation: coarseLocation() } },
    { $set: { publicDistanceKm: { $multiply: [6378.1, { $acos: { $max: [-1, { $min: [1, cosAngle] }] } }] } } },
    { $match: { publicDistanceKm: { $lte: options.radiusKm } } },
    ...activeOwnerStages(),
    { $sort: { publicDistanceKm: 1, _id: 1 } },
    { $limit: options.limit },
    { $project: { ...publicFields(), distanceBandKm: { $ceil: "$publicDistanceKm" } } }
  ];
}
export function validateDiscoveryId(id) {
  if (typeof id !== "string" || !/^[a-fA-F0-9]{24}$/.test(id)) {
    throw Object.assign(new Error("Invalid charger ID"), { status: 400 });
  }
  return id;
}
export function buildDiscoveryDetailsPipeline(objectId) {
  return [{ $match: { ...discoveryEligibility(), _id: objectId } }, ...activeOwnerStages(), { $limit: 1 }, { $project: publicFields() }];
}

// Use the same response boundary for the nearby list and a direct lookup.
// Do not serialize a complete aggregation result, even if the projection changes.
export function publicCharger(row, nearby = false) {
  const id = typeof row?._id === "string" ? row._id : row?._id?.toHexString?.();
  if (typeof id !== "string" || !/^[a-f0-9]{24}$/.test(id)) return null;
  const { chargingType, connectorTypes, powerKW, pricePerKWhPaise, city } = row;
  if (row.availabilityStatus !== "available" || row.currency !== "INR" ||
      !["ac", "dc"].includes(chargingType) || !Array.isArray(connectorTypes) ||
      !connectorTypes.length || connectorTypes.length > connectors.size ||
      new Set(connectorTypes).size !== connectorTypes.length || !connectorTypes.every(c => connectors.has(c)) ||
      !Number.isFinite(powerKW) || powerKW < 0.1 || powerKW > 500 ||
      !Number.isSafeInteger(pricePerKWhPaise) || pricePerKWhPaise < 1 || pricePerKWhPaise > 10000) return null;

  if (typeof city !== "string" || !city.trim() || city.length > 80 ||
      !contactFreeAddress([city]) || /[\p{N}\p{Cc}\p{Cf}]/u.test(city.normalize("NFKC"))) return null;
  const { latitude, longitude } = row.approximateLocation ?? {};
  const onGrid = (n, bound) => Number.isFinite(n) && Math.abs(n) <= bound && Number(n.toFixed(2)) === n;
  if (!onGrid(latitude, 90) || !onGrid(longitude, 180)) return null;
  const result = {
    _id: id, chargingType, connectorTypes: [...connectorTypes], powerKW, pricePerKWhPaise,
    currency: "INR", availabilityStatus: "available", city: city.trim(),
    approximateLocation: { latitude, longitude }, bookingEnabled: false,
  };
  if (nearby) {
    const km = row.distanceBandKm;
    if (!Number.isInteger(km) || km < 0 || km > 50) return null;
    result.distanceBandKm = km;
  }
  return result;
}
