# Check a field walk locally

Run from the planner repository root. The verifier reads three private files and writes summary JSON to stdout only. Keep all three inputs outside the repository. It does not upload, apply or save any calibration.

1. In Projects, open the project's menu and select **Save to a file**. This produces a one-project backup with saved RF settings. The **Design file (JSON)** export also works, but uses default RF settings. Check the reported settings before comparing results.
2. On the Android handset, mark A and B and export the walk using **Export for planner**. Use the same floor and drawing. Confirm radio tags against the actual AP inventory, including after roaming. Collect a replacement walk if the phone hides a radio tag.
3. Prepare a separate local mapping JSON. Copy the campus and building keys from the design and enter both landmark coordinates in metres, X right and Y down from the top left. Match each observed radio tag to an indoor AP in that building. The example keys and coordinates are fictitious.

```json
{
  "floor": {"campus":"N","building":"A","floor":1},
  "marks": [{"x":3,"y":3},{"x":19,"y":3}],
  "mapping": {"deadbeef":"N-A1-AP-01"}
}
```

```sh
node tests-e2e/workflow/evidence/verify.mjs "$HOME/private/design.json" "$HOME/private/walk.json" "$HOME/private/mapping.json"
node --test tests-e2e/workflow/evidence/*.test.mjs
```

Exit 2 blocks malformed, ambiguous, simulated or unmapped inputs. Exit 1 means the baseline comparison ran but calibration did not qualify. Exit 0 means the native fit met its internal statistical checks. It does **not** prove that the measurements are authentic, that the AP mapping is correct, or that the release is ready. A false simulation flag alone cannot establish provenance.

The baseline covers matched readings. Bias is predicted minus observed signal in dB. At least 20 usable readings per band are needed to fit that band. Qualification also requires at least 150 fitted readings spanning five or more distinct 10 m blocks and lower RMSE on held-out locations. Review exclusions and per-band counts. Validate separately on a second real walk before relying on a fit. No raw readings, locations, network identifiers, file paths, project names or site names appear in the summary.

## Starter task

In verify.test.mjs, add a synthetic mixed-band case with 19 readings on one band and 20 on another. Verify both contribute to the baseline, only 20 contribute to the fit, and the fit stays unqualified. Run the test command above.
