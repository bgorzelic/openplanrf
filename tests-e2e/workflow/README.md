# Editable drawings and indoor survey review

This branch builds an offline review edition. It reuses the real Import, Design, RF and calibration code. It does not change the standard build, installer or hosted site. Use a fresh browser profile for test projects. This is a local review, with synthetic data and uncalibrated predictions.

## Try it

Open **OpenplanRF-Review.html** in a recent desktop Chromium browser. Allow local browser storage. All three samples are built in. The files beside the HTML exercise the same workflow through a file picker.

1. Choose **Import PDF / CAD** from Projects. Choose **Sample DXF** or **Sample PDF**. For your own PDF select a page and set a known distance with two clicks. Use full sheet width only when you know that exact width. Both clinic examples span 20 m including the margins. Check DXF units and layers, or select an IFC storey.
2. Choose **Review walls**. The sample has five segments and two rooms. Select a segment, change its material, thickness or endpoints and press **Apply edit**. To draw a new wall, use **Add wall** and tap two endpoints. Use the segment list for precise selection.
3. Choose **Create design**. Confirm two APs, inspect coverage, and reopen the project. **Floor plan → Edit walls** changes RF geometry while retaining the room polygons and AP locations. Use **Apply walls**, verify the save status, and use **Undo** to reverse an edit. Reimport to change room topology or scale.
4. Choose **Floor plan → Import site survey → Try sample walk**. Select the first indoor AP for the radio and tap **Preview readings**. Expect 25 matched and 0 excluded. The sample is simulated. It cannot calibrate the design. For a manual test choose **Import field walk** and open walk.json. Enter A = (2, 2) and B = (18, 2) in metres from the upper left, in that order.
5. For field measurements, open the same drawing in the Android field app. Mark A and B, collect connected-radio taps and export the planner JSON. Match the floor, landmarks and radio tags. Skip unknown APs. Compare the uncalibrated baseline, errors and exclusions. **Review fit** requires 20 matched field samples on one band. Review the native held-out verdict separately before applying any fit. The survey remains in memory until cleared, invalidated or reloaded.

## Limits to check before merging

- One floor per project. DXF and IFC are supported. Export DWG to DXF first. PDF detection produces candidate wall segments. Trace missing raster material and check layers, wall gaps and scale. There is no round-trip PDF or CAD authoring.
- Only the derived geometry and source name enter the design. Review material assumptions. A metal-bearing IFC stack needs an explicit whole-wall substitute. The substitution retains thickness and adds a note. It is an approximation. The original file stays intact.
- The review limits imported vector geometry to 1,000 segments, 200 rooms, 500 m per side and 40,000 m². The source file limit is 64 MiB. Plan JSON must fit within 32 MiB. The walk limit is 8 MB, 5,000 readings and 100 radios.
- This is a file handoff. Android reports the connected radio only. No passive multi-radio capture, live streaming, iOS capture changes or external adapter testing are included. Locations, timestamps, radio tags and drawings can identify a site. Use trusted transfers. Keep private jobs and captures out of version control.
- Before release test a real Pixel walk and share sheet, iPad Safari touch in both orientations, a measured scale reference and a separate hold-out walk. Verify room boundaries, AP mapping after roaming, same-band prediction residuals and pre/post fit error. Test project backup and restore on the release build.

## Build and verify

Use the repository's Node and Python setup. From the repository root run

```sh
for folder in engine importer explorer tests-e2e
do
  (cd "$folder" && npm ci)
done
(cd explorer && python3 spec.py)
node tests-e2e/workflow/build.mjs
node --test tests-e2e/workflow/drawing/*.test.mjs tests-e2e/workflow/survey/*.test.mjs
(cd tests-e2e && npx playwright install chromium)
node tests-e2e/workflow/smoke.mjs
node tests-e2e/workflow/survey/browser.mjs
bash scripts/check.sh
```

Output lives in dist/workflow/. The browser smoke test uses a temporary isolated profile. Set SHOTS to an existing directory for captures. REVIEW_URL can target the built HTML on a loopback server. Avoid real projects in this review.

## Integration decision · 2027-01-02

A build-time mirror isolates these changes under tests-e2e per the repository ownership split. Integration points fail if a build anchor changes. The inner importer runs in a sandbox with a private message channel. The standard build remains independent. Before merging into the release workflow, move these calls into the owned entry points with the maintainer, remove the mirror, retain the tests and record the shipping decision. Review whether to keep the embedded importer in the offline edition only.

## Starter task

Add an imperial DXF fixture to drawing/drawing.test.mjs using the same clinic outline. Confirm the recovered dimensions and AP locations match the metric version within 2 cm. Run the drawing test command above without changing any pinned results.
