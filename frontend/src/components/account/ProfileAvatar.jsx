import "./ProfileAvatar.css";

// Generate initials from user's name
const getInitials = (name) => {
  const words = (name || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  return (
    words
      .slice(0, 2)
      .map((word) => word[0])
      .join("")
      .toUpperCase() || "U"
  );
};

// Display reusable account avatar
const ProfileAvatar = ({ name, imageUrl, size = "medium" }) => {
  return (
    <div
      className={`wh-avatar wh-avatar--${size}`}
      aria-label={`${name || "User"} avatar`}
    >
      {imageUrl ? (
        <img
          src={imageUrl}
          alt={`${name || "User"} profile`}
        />
      ) : (
        <span>{getInitials(name)}</span>
      )}
    </div>
  );
};

export default ProfileAvatar;
