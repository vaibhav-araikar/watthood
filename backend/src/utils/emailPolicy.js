import { readFileSync } from "node:fs";

import { domainToASCII } from "node:url";

import { Resolver } from "node:dns/promises";

// Load the reviewed local disposable email blocklist
const blocklist = new Set(
  readFileSync(
    new URL("../data/disposable_email_blocklist.conf", import.meta.url),
    "utf8",
  )
    .split(/\r?\n/)
    .map((line) => line.trim().toLowerCase())
    .filter((line) => line && !line.startsWith("#")),
);

// Bound DNS lookup duration
const resolver = new Resolver({
  timeout: 2000,
  tries: 2,
});

// Generate consistent email policy errors
const emailError = (code, message, status) => {
  const error = new Error(message);

  error.code = code;
  error.status = status;

  return error;
};

// Extract and normalize email domain
export const getEmailDomain = (email) => {
  if (typeof email !== "string") {
    return null;
  }

  const parts = email.trim().split("@");

  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return null;
  }

  const domain = domainToASCII(parts[1].trim().toLowerCase());

  if (
    domain.length > 253 ||
    !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(
      domain,
    )
  ) {
    return null;
  }

  return domain;
};

// Detect disposable domains and their subdomains
export const isDisposableEmail = (email, domains = blocklist) => {
  const domain = getEmailDomain(email);

  if (!domain) {
    return false;
  }

  const labels = domain.split(".");

  for (let index = 0; index < labels.length - 1; index++) {
    const candidate = labels.slice(index).join(".");

    if (domains.has(candidate)) {
      return true;
    }
  }

  return false;
};

// Identify permanent DNS failures
const isMissingDnsRecord = (error) =>
  ["ENODATA", "ENOTFOUND"].includes(error.code);

// Validate email receiving capability
export const checkMailDomain = async (domain, dns = resolver) => {
  try {
    const records = await dns.resolveMx(domain);

    if (records.length > 0) {
      return records.some(
        ({ exchange }) =>
          typeof exchange === "string" && exchange !== "" && exchange !== ".",
      );
    }
  } catch (error) {
    if (!isMissingDnsRecord(error)) {
      throw error;
    }

    if (error.code === "ENOTFOUND") {
      return false;
    }
  }

  // Support legitimate implicit-MX domains
  const results = await Promise.allSettled([
    dns.resolve4(domain),
    dns.resolve6(domain),
  ]);

  if (
    results.some(
      (result) => result.status === "fulfilled" && result.value.length > 0,
    )
  ) {
    return true;
  }

  const temporaryFailure = results.find(
    (result) =>
      result.status === "rejected" && !isMissingDnsRecord(result.reason),
  );

  if (temporaryFailure) {
    throw temporaryFailure.reason;
  }

  return false;
};

// Enforce email policy before registration or OTP delivery
export const assertAllowedEmail = async (
  email,
  { domains = blocklist, dns = resolver } = {},
) => {
  const domain = getEmailDomain(email);

  if (!domain) {
    throw emailError(
      "INVALID_EMAIL_DOMAIN",
      "Enter a valid email address.",
      400,
    );
  }

  // Reject disposable addresses before DNS or email delivery
  if (isDisposableEmail(email, domains)) {
    throw emailError(
      "DISPOSABLE_EMAIL",
      "Temporary email addresses are not supported. Please use a permanent email address.",
      400,
    );
  }

  let acceptsMail;

  try {
    acceptsMail = await checkMailDomain(domain, dns);
  } catch {
    throw emailError(
      "EMAIL_DNS_UNAVAILABLE",
      "Email verification is temporarily unavailable. Please try again.",
      503,
    );
  }

  if (!acceptsMail) {
    throw emailError(
      "EMAIL_DOMAIN_NOT_ACCEPTING_MAIL",
      "This email domain cannot receive email.",
      400,
    );
  }

  return true;
};
