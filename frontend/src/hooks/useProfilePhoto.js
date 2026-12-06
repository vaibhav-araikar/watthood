import { useEffect, useState } from "react";

import { getProfileError } from "../services/profile.service.js";

// Retrieve and manage authenticated profile image
const useProfilePhoto = (user, loadProfilePhoto) => {
  const userId = user?.id;
  const profileImage = user?.profileImage;

  const [attempt, setAttempt] = useState(0);

  const [photo, setPhoto] = useState(null);

  const requestKey = `${userId}:${profileImage}:${attempt}`;

  useEffect(() => {
    if (!userId || !profileImage) {
      return;
    }

    const controller = new AbortController();

    let objectUrl = null;

    // Retrieve private profile image from backend
    const retrievePhoto = async () => {
      try {
        const blob = await loadProfilePhoto(
          controller.signal,
        );

        if (controller.signal.aborted) {
          return;
        }

        if (
          !(blob instanceof Blob) ||
          blob.type !== "image/webp"
        ) {
          throw new Error("Invalid profile image response");
        }

        objectUrl = URL.createObjectURL(blob);

        setPhoto({
          key: requestKey,
          imageUrl: objectUrl,
          error: "",
        });
      } catch (error) {
        if (controller.signal.aborted) {
          return;
        }

        const message = await getProfileError(error);

        if (!controller.signal.aborted) {
          setPhoto({
            key: requestKey,
            imageUrl: null,
            error: message,
          });
        }
      }
    };

    void retrievePhoto();

    // Cancel old requests and release unused image URLs
    return () => {
      controller.abort();

      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [
    userId,
    profileImage,
    requestKey,
    loadProfilePhoto,
  ]);

  // Never display an image belonging to an old profile
  const currentPhoto =
    userId &&
    profileImage &&
    photo?.key === requestKey
      ? photo
      : null;

  return {
    imageUrl: currentPhoto?.imageUrl || null,

    error: currentPhoto?.error || "",

    loading: Boolean(
      userId && profileImage && !currentPhoto
    ),

    retry: () => setAttempt((value) => value + 1),
  };
};

export default useProfilePhoto;
