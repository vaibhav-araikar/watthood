import { readFileSync, writeFileSync } from "node:fs";
import { colors, fontFamily, radii } from "../design-tokens/tokens.js";

const lines = ["/* Generated from tokens.js. Do not edit directly. */", "@theme static {"];

for (const [name, value] of Object.entries(colors)) {
    lines.push(`    --color-${name}: ${value};`);
}

lines.push(`    --font-sans: "${fontFamily}", sans-serif;`);

for (const [name, value] of Object.entries(radii)) {
    lines.push(`    --radius-${name}: ${value}px;`);
}

lines.push("}", "");
const css = lines.join("\n");
const output = new URL("../design-tokens/theme.css", import.meta.url);

if (process.argv.includes("--check")) {
    // Normalize Windows line endings before checking for stale tokens.
    if (readFileSync(output, "utf8").replace(/\r\n/g, "\n") !== css) {
        throw new Error("Theme CSS is stale. Run npm run generate:theme.");
    }
    console.log("Theme CSS is up to date");
} else {
    writeFileSync(output, css);
    console.log("Theme CSS generated successfully");
}
