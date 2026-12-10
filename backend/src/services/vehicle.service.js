import Vehicle from "../models/vehicle.model.js";

// Return only public vehicle information
const formatVehicle = (vehicle) => {
  if (!vehicle) {
    return null;
  }

  return {
    id: vehicle._id.toString(),
    manufacturer: vehicle.manufacturer,
    model: vehicle.model,
    nickname: vehicle.nickname,
    vehicleType: vehicle.vehicleType,
    batteryCapacityKWh: vehicle.batteryCapacityKWh,
    connectorTypes: vehicle.connectorTypes,
    isDefault: vehicle.isDefault,
    createdAt: vehicle.createdAt,
    updatedAt: vehicle.updatedAt,
  };
};

// Restrict vehicle operations to the authenticated owner
const getVehicleFilter = (userId, vehicleId) => ({
  _id: vehicleId,
  userId,
  archivedAt: null,
});

// Identify default vehicle conflicts
const isDefaultConflict = (error) =>
  error.code === 11000 && error.keyPattern?.userId === 1;

// Create a new electric vehicle
export const createVehicle = async (userId, data) => {
  const existingVehicle = await Vehicle.exists({
    userId,
    archivedAt: null,
  });

  // Automatically select the first vehicle as default
  const vehicleData = {
    manufacturer: data.manufacturer,
    model: data.model,
    nickname: data.nickname ?? "",
    vehicleType: data.vehicleType,
    batteryCapacityKWh: data.batteryCapacityKWh,
    connectorTypes: data.connectorTypes,
    userId,
    isDefault: !existingVehicle,
  };

  try {
    const vehicle = await Vehicle.create(vehicleData);

    return formatVehicle(vehicle);
  } catch (error) {
    // Handle concurrent first-vehicle creation safely
    if (vehicleData.isDefault && isDefaultConflict(error)) {
      const vehicle = await Vehicle.create({
        ...vehicleData,
        isDefault: false,
      });

      return formatVehicle(vehicle);
    }

    throw error;
  }
};

// Retrieve all active vehicles belonging to a user
export const getVehicles = async (userId) => {
  const vehicles = await Vehicle.find({
    userId,
    archivedAt: null,
  })
    .sort({
      isDefault: -1,
      createdAt: -1,
    })
    .lean();

  return vehicles.map(formatVehicle);
};

// Retrieve an individual vehicle
export const getVehicle = async (userId, vehicleId) => {
  const vehicle = await Vehicle.findOne(
    getVehicleFilter(userId, vehicleId),
  ).lean();

  return formatVehicle(vehicle);
};

// Update editable vehicle information
export const updateVehicle = async (userId, vehicleId, data) => {
  const allowedFields = [
    "manufacturer",
    "model",
    "nickname",
    "vehicleType",
    "batteryCapacityKWh",
    "connectorTypes",
  ];

  const updates = {};

  // Prevent unauthorized field modification
  for (const field of allowedFields) {
    if (Object.hasOwn(data, field)) {
      updates[field] = data[field];
    }
  }

  if (Object.keys(updates).length === 0) {
    throw new Error("No valid vehicle updates provided");
  }

  const vehicle = await Vehicle.findOneAndUpdate(
    getVehicleFilter(userId, vehicleId),
    {
      $set: updates,
    },
    {
      returnDocument: "after",
      runValidators: true,
    },
  ).lean();

  return formatVehicle(vehicle);
};

// Archive a vehicle without deleting historical records
export const archiveVehicle = async (userId, vehicleId) => {
  const result = await Vehicle.updateOne(getVehicleFilter(userId, vehicleId), {
    $set: {
      archivedAt: new Date(),
      isDefault: false,
    },
  });

  return result.matchedCount === 1;
};

// Set the preferred vehicle for charging discovery
export const setDefaultVehicle = async (userId, vehicleId) => {
  const existingVehicle = await Vehicle.findOne(
    getVehicleFilter(userId, vehicleId),
  ).lean();

  if (!existingVehicle) {
    return null;
  }

  // Avoid unnecessary updates to the current default
  if (existingVehicle.isDefault) {
    return formatVehicle(existingVehicle);
  }

  // Remove the previous default vehicle selection
  await Vehicle.updateMany(
    {
      userId,
      isDefault: true,
      _id: {
        $ne: vehicleId,
      },
    },
    {
      $set: {
        isDefault: false,
      },
    },
  );

  try {
    const vehicle = await Vehicle.findOneAndUpdate(
      getVehicleFilter(userId, vehicleId),
      {
        $set: {
          isDefault: true,
        },
      },
      {
        returnDocument: "after",
        runValidators: true,
      },
    ).lean();

    return formatVehicle(vehicle);
  } catch (error) {
    // Handle simultaneous default vehicle requests
    if (isDefaultConflict(error)) {
      const conflict = new Error(
        "Default vehicle has changed. Please try again.",
      );

      conflict.code = "DEFAULT_VEHICLE_CONFLICT";

      throw conflict;
    }

    throw error;
  }
};
