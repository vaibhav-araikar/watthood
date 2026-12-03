import bcrypt from "bcrypt";

const SALT_ROUNDS = 12;

// Convert plain password into a secure hash
export const hashPassword = async (password) => {
  if (
    typeof password !== "string" ||
    Buffer.byteLength(password, "utf8") > 72
  ) {
    throw new Error("Invalid password");
  }

  return await bcrypt.hash(password, SALT_ROUNDS);
};

// Compare entered password with stored hash
export const comparePassword = async (password, passwordHash) => {
  if (
    typeof password !== "string" ||
    Buffer.byteLength(password, "utf8") > 72
  ) {
    return false;
  }

  return await bcrypt.compare(password, passwordHash);
};
