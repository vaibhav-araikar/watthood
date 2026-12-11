import test from "node:test";
import assert from "node:assert/strict";

import {
  getEmailDomain,
  isDisposableEmail,
  assertAllowedEmail,
} from "../src/utils/emailPolicy.js";

const domains = new Set([
  "mailinator.com",
  "tempmail.test",
  "10minutemail.com",
]);

const validDns = {
  resolveMx: async () => [
    {
      priority: 10,
      exchange: "mail.example.net",
    },
  ],
};

const dnsError = (code) => Object.assign(new Error(code), { code });

// Normalize email domains
test("Normalize uppercase email domain", () => {
  assert.equal(getEmailDomain("user@GMAIL.COM"), "gmail.com");
});

// Reject malformed email domains
test("Reject malformed email domain", () => {
  assert.equal(getEmailDomain("invalid"), null);
  assert.equal(getEmailDomain("user@localhost"), null);
});

// Block known disposable emails
test("Detect disposable email domains", () => {
  assert.equal(isDisposableEmail("user@mailinator.com", domains), true);
});

// Prevent disposable subdomain bypass
test("Detect disposable email subdomains", () => {
  assert.equal(isDisposableEmail("user@abc.mailinator.com", domains), true);
});

// Allow legitimate unrelated domains
test("Allow permanent email domains", async () => {
  assert.equal(
    await assertAllowedEmail("user@gmail.com", {
      domains,
      dns: validDns,
    }),
    true,
  );
});

// Block disposable email before DNS lookup
test("Reject disposable email before DNS", async () => {
  await assert.rejects(
    () =>
      assertAllowedEmail("user@mailinator.com", {
        domains,

        dns: {
          resolveMx: async () => assert.fail("DNS must not be called"),
        },
      }),

    { code: "DISPOSABLE_EMAIL" },
  );
});

// Reject domains explicitly accepting no email
test("Reject null MX email domain", async () => {
  await assert.rejects(
    () =>
      assertAllowedEmail("user@example.net", {
        domains,

        dns: {
          resolveMx: async () => [
            {
              priority: 0,
              exchange: ".",
            },
          ],
        },
      }),

    { code: "EMAIL_DOMAIN_NOT_ACCEPTING_MAIL" },
  );
});

// Support implicit MX records
test("Accept valid A record fallback", async () => {
  assert.equal(
    await assertAllowedEmail("user@example.net", {
      domains,

      dns: {
        resolveMx: async () => {
          throw dnsError("ENODATA");
        },

        resolve4: async () => ["192.0.2.10"],

        resolve6: async () => [],
      },
    }),

    true,
  );
});

// Reject nonexistent domains
test("Reject nonexistent email domain", async () => {
  await assert.rejects(
    () =>
      assertAllowedEmail("user@example.net", {
        domains,

        dns: {
          resolveMx: async () => {
            throw dnsError("ENOTFOUND");
          },
        },
      }),

    { code: "EMAIL_DOMAIN_NOT_ACCEPTING_MAIL" },
  );
});

// Allow users to retry transient DNS failures
test("Handle temporary DNS failures safely", async () => {
  await assert.rejects(
    () =>
      assertAllowedEmail("user@example.net", {
        domains,

        dns: {
          resolveMx: async () => {
            throw dnsError("ETIMEOUT");
          },
        },
      }),

    { code: "EMAIL_DNS_UNAVAILABLE" },
  );
});
