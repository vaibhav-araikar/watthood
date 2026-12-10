// Supported charging property categories
export const PROPERTY_TYPES = [
  { value: "independent_house", label: "Independent house" },
  { value: "apartment", label: "Apartment" },
  { value: "commercial", label: "Commercial property" },
  { value: "other", label: "Other property" },
];

// Supported property authorization categories
export const PROPERTY_AUTHORIZATION_TYPES = [
  { value: "owner", label: "Property owner" },
  { value: "tenant", label: "Tenant" },
  { value: "authorized_user", label: "Authorized user" },
];

// Required host application declarations
export const HOST_DECLARATIONS = [
  {
    key: "hasPropertyPermission",
    label: "I have permission to offer EV charging at this property.",
  },
  {
    key: "acceptsSafetyRequirements",
    label:
      "I agree to comply with applicable electrical and charging safety requirements.",
  },
  {
    key: "confirmsInformationAccuracy",
    label: "I confirm that the information provided is accurate.",
  },
];

// Application status display information
export const HOST_STATUS = {
  draft: {
    label: "Draft",
    description: "Complete and submit your application for review.",
  },

  pending_review: {
    label: "Pending review",
    description: "Your application is awaiting verification.",
  },

  approved: {
    label: "Approved",
    description: "Your host application has been approved.",
  },

  rejected: {
    label: "Rejected",
    description:
      "Your application was not approved. Review the feedback below.",
  },
};

// Generate editable host application information
export const createHostForm = (application) => ({
  displayName: application?.displayName ?? "",

  propertyType: application?.propertyType ?? "independent_house",

  propertyAuthorization: application?.propertyAuthorization ?? "owner",

  address: {
    addressLine1: application?.address?.addressLine1 ?? "",
    addressLine2: application?.address?.addressLine2 ?? "",
    city: application?.address?.city ?? "",
    state: application?.address?.state ?? "",
    postalCode: application?.address?.postalCode ?? "",
    country: "India",
  },

  declarations: {
    hasPropertyPermission:
      application?.declarations?.hasPropertyPermission ?? false,

    acceptsSafetyRequirements:
      application?.declarations?.acceptsSafetyRequirements ?? false,

    confirmsInformationAccuracy:
      application?.declarations?.confirmsInformationAccuracy ?? false,
  },
});

// Normalize host information before saving
export const normalizeHostForm = (form) => ({
  displayName: form.displayName.trim(),

  propertyType: form.propertyType,

  propertyAuthorization: form.propertyAuthorization,

  address: {
    addressLine1: form.address.addressLine1.trim(),
    addressLine2: form.address.addressLine2.trim(),
    city: form.address.city.trim(),
    state: form.address.state.trim(),
    postalCode: form.address.postalCode.trim(),
    country: "India",
  },

  declarations: {
    ...form.declarations,
  },
});

// Confirm all required declarations have been accepted
export const hasAcceptedDeclarations = (form) =>
  HOST_DECLARATIONS.every(({ key }) => form.declarations[key] === true);

// Validate basic host application details
export const validateHostForm = (form) => {
  if (form.displayName.length < 2) {
    return "Enter a valid host display name.";
  }

  if (!form.address.addressLine1 || !form.address.city || !form.address.state) {
    return "Complete all required address fields.";
  }

  if (!/^[1-9][0-9]{5}$/.test(form.address.postalCode)) {
    return "Enter a valid 6-digit Indian PIN code.";
  }

  return "";
};
