# Security policy

## Reporting a vulnerability

Report privately through GitHub: **Security** tab, then **Report a vulnerability** (https://github.com/bgorzelic/openplanrf/security/advisories/new). Please do not open a public issue.

Include what you found, how to reproduce it, and the version or commit. Expect an acknowledgement within a week. This is a volunteer project, so fix timelines depend on severity and maintainer availability.

## Scope

- The apps run in the browser and keep plans and designs on the machine. They go online only for features the user starts, such as address search, map imagery, a connected model server, or feedback in a hosted build. Any other way to make a design leave the machine is in scope.
- The importer parses untrusted files (PDF, DXF, IFC, images). Crashes, hangs or script execution triggered by a crafted file are in scope.
- The hosted test build's sign-in gate (`middleware.js`) is in scope.
- Model accuracy is not a security matter. Predictions are uncalibrated; see the README.

## Secrets

If you find a credential in this repository or its history, report it the same way. Do not post the value anywhere.
