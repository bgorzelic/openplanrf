# Working in this repository (humans and agents)

- **Vendor-agnostic.** No vendor branding in the product. Product and file-format names appear only to describe interoperability.
- **Every hardware value has a source.** Vendor profiles cite a datasheet or FCC filing (URL and access date); anything else is labelled an assumption. `REF-*` profiles are typical values, never presented as a product.
- **No private data.** No customer floor plans, captures or survey files in the repo, tests or fixtures. Fixtures are synthetic or carry an explicit redistributable licence.
- **Honest numbers.** Predictions are uncalibrated unless calibrated; say so wherever a dBm figure is shown.
- **One owner per path.** Claude builds `engine/`, `importer/`, `explorer/`. Codex verifies in `tests-e2e/` against the built apps (read-only on the others). Cross-path proposals go in the proposer's own folder as notes. Decisions go in `DECISIONS.md`, dated, with the reason.
- **Before a commit:** all three test suites and the hosted gate tests pass, the apps build, and a secret scan is clean. `scripts/check.sh` runs all of this. Stage explicit paths, never everything.

Tests: `cd engine && node --test tests/*.test.mjs`, `cd explorer && python3 spec.py && node --test tests/*.test.mjs`, `cd importer && node --test tests/*.test.mjs`, and the hosted gate from the repo root with `npm test`.

Browser verification: follow `tests-e2e/README.md` (Playwright against the built explorer). The ordinary pre-commit check (`scripts/check.sh`) is separate: it does not install browsers or run E2E. The CI `e2e` job runs the Playwright tests after the explorer job.
