// Get permissions based on current user role
export const getPermissions = (user) => {
  const isVerified =
    user.accountStatus === "active" &&
    Boolean(user.emailVerifiedAt) &&
    Boolean(user.phoneVerifiedAt);

  const isDriver = user.role === "driver";

  const isPendingHost = user.role === "pending_host";

  const isVerifiedHost = user.role === "verified_host";

  const isKnownRole = isDriver || isPendingHost || isVerifiedHost;

  return {
    canSearchChargers: isVerified && isKnownRole,

    canBookCharging: isVerified && isKnownRole,

    canApplyAsHost: isVerified && isDriver,

    canViewHostApplication: isVerified && (isPendingHost || isVerifiedHost),

    canManageChargers: isVerified && isVerifiedHost,

    canAcceptBookings: isVerified && isVerifiedHost,

    canAccessHostPayouts: isVerified && isVerifiedHost,
  };
};
