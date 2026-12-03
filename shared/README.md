# Shared

Platform-independent contracts, types, validation schemas, constants, design tokens and formatting utilities. Do not expose secrets or server-only modules. Implementation starts at Stage 04.

This private local package has no external dependencies. Install it from frontend/ and backend/ with `npm install ../shared`. Import from `@watthood/shared` and import `@watthood/shared/theme.css` from the web stylesheet after Tailwind. Run `npm run generate:theme` after changing tokens and `npm test` before committing. Commit the generated CSS. Keep the entire repository available at build time. The JSON Schema is a portable health contract for future Python tooling; the JavaScript guard is a lightweight runtime check, not a general JSON Schema validator. Booking identifiers are proposed; the booking transition rules are not implemented. The money helper is display-only. Mobile and Python integration remain planned and require platform testing.
