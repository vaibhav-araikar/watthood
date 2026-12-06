import api from "./api.js";

// Update authenticated user profile
export const updateUserProfile = async (accessToken, profileData) => {
  const response = await api.patch("/auth/me", profileData, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  return response.data;
};

// Upload or replace profile picture
export const uploadProfileImage = async (accessToken, imageFile) => {
  const formData = new FormData();

  formData.append("profileImage", imageFile);

  const response = await api.post("/auth/profile-image", formData, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": null,
    },
  });

  return response.data;
};

// Retrieve authenticated user's profile picture
export const getProfileImage = async (accessToken, signal) => {
  const response = await api.get("/auth/profile-image", {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },

    responseType: "blob",

    signal,
  });

  return response.data;
};

// Remove authenticated user's profile picture
export const removeProfileImage = async (accessToken) => {
  const response = await api.delete("/auth/profile-image", {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  return response.data;
};

// Get a safe profile error message
export const getProfileError = async (error) => {
  let data = error.response?.data;

  // Image retrieval errors may be returned as Blob data
  if (data instanceof Blob) {
    try {
      data = JSON.parse(await data.text());
    } catch {
      data = null;
    }
  }

  if (Array.isArray(data?.errors) && data.errors.length > 0) {
    return data.errors.map((item) => item.message).join(" | ");
  }

  return (
    data?.message || error.message || "Something went wrong. Please try again."
  );
};
