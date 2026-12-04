import { getCountries, getCountryCallingCode, parsePhoneNumberFromString } from "libphonenumber-js";

const names = new Intl.DisplayNames(["en"], { type: "region" });
export const countries = getCountries().map(code => ({ code, name: names.of(code) || code, dial: `+${getCountryCallingCode(code)}` })).sort((a,b) => a.name.localeCompare(b.name));

// Normalize a national or pasted international number to E.164.
export const normalizePhone = (value, country) => {
  const parsed = parsePhoneNumberFromString(value.trim(), { defaultCountry: country, extract: false });
  if (!parsed?.isPossible() || parsed.countryCallingCode !== getCountryCallingCode(country) || (parsed.country && parsed.country !== country) || parsed.ext) return null;
  return parsed.number;
};
