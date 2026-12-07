// Default notification channel preferences
export const DEFAULT_NOTIFICATION_CHANNELS = Object.freeze({
  inApp: true,
  email: true,
  push: false,
});

// Default notification category preferences
export const DEFAULT_NOTIFICATION_CATEGORIES = Object.freeze({
  bookingUpdates: true,
  chargingUpdates: true,
  nearbyChargingOpportunities: true,
  paymentUpdates: true,
  offersAndPromotions: false,
  productUpdates: false,
});

// Return independent default notification preferences
export const createDefaultNotificationPreferences = () => {
  return {
    channels: {
      ...DEFAULT_NOTIFICATION_CHANNELS,
    },

    categories: {
      ...DEFAULT_NOTIFICATION_CATEGORIES,
    },
  };
};
