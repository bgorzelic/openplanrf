# Indoor survey review

Use the isolated review build. Open the Clinic sample and choose **Calibrate → Try sample walk**. It fills landmarks A and B at (2, 2) and (18, 2) metres. Select the first indoor AP for the sample radio and choose **Preview readings**. Expect 25 matches. Simulation files can never be applied through this workflow.

For a field walk use **Import field walk** with an `openplan-survey/taps` v1 JSON export. Pick the building and floor. Match the same two landmarks in the same order on the map or enter their plan coordinates in metres. Keep the image proportions unchanged. Match each pseudonymous radio tag to a known indoor AP in that building. Tags provide grouping only. Skip uncertain matches. Preview residuals against the uncalibrated baseline.

**Review fit** opens the existing calibration verdict for field data with at least 20 accepted readings on a single band. It does not apply changes. The production verdict checks sample count, spatial coverage and accuracy on held-out blocks. A fit can still be uncalibrated. Survey data remains in memory. Clear the walk when done. Changing design geometry or RF settings requires registration again.

Run `node --test tests-e2e/workflow/survey/walk.test.mjs` from the repo root. With the Explorer and browser test dependencies installed, run `node tests-e2e/workflow/survey/browser.mjs` for a touch smoke test in Chromium.

## Starter task

Show the number of readings next to each radio in `survey/index.js` to help prioritize matching. Count only that radio's observations and preserve manual selection. Add a two-radio synthetic fixture to the browser test and verify that the per-radio counts sum to the tagged total.
