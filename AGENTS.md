# Working in this repository (humans and agents)

- **Vendor-agnostic.** No vendor branding in the product. Product and file-format names appear only to describe interoperability.
- **Every hardware value has a source.** Vendor profiles cite a datasheet or FCC filing (URL and access date); anything else is labelled an assumption. `REF-*` profiles are typical values, never presented as a product.
- **No private data.** No customer floor plans, captures or survey files in the repo, tests or fixtures. Fixtures are synthetic or carry an explicit redistributable licence.
- **Honest numbers.** Predictions are uncalibrated unless calibrated; say so wherever a dBm figure is shown.
- **One owner per path.** Claude builds `engine/`, `importer/`, `explorer/` and `regression/`. Codex verifies in `tests-e2e/` against the built apps (read-only on the others). Cross-path proposals go in the proposer's own folder as notes. Decisions go in `DECISIONS.md`, dated, with the reason.
- **Leave a way in.** When you finish, look for one small, separate leftover that a newcomer could do, and draft it as a starter task: the problem, the file, when it is done, how to check it. Post nothing in public without the maintainer's yes.
- **Before a commit:** the regression suite passes (`node regression/run.mjs`, see `regression/README.md`), the apps build, and a secret scan is clean. A changed pinned result is committed only when the change was intended, with the reason. `scripts/check.sh` runs all of this. Stage explicit paths, never everything.

Tests: `node regression/run.mjs`, or one area while working: `node regression/run.mjs survey`. Areas, pinned results and how to add to the suite: `regression/README.md`.

Browser verification: follow `tests-e2e/README.md` (Playwright against the built explorer). The ordinary pre-commit check (`scripts/check.sh`) is separate: it does not install browsers or run E2E. The CI `e2e` job runs the Playwright tests after the explorer job.
