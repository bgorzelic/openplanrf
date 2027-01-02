# iPad Safari acceptance run

Keep a synthetic browser result and a witnessed field run separate. A desktop WebKit test cannot establish that Safari opened the Files picker or that the Pixel recorded a particular site. Record blocked steps as blocked.

## Repeatable browser check

Build the normal offline explorer from the candidate revision using the repository build instructions. From the repository root, run

```sh
(cd tests-e2e && npm ci && npx playwright install webkit chromium)
ENGINE=webkit node tests-e2e/workflow/ipad/run.mjs
ENGINE=chromium node tests-e2e/workflow/ipad/run.mjs
```

The default target is `explorer/openplan-explorer.html`. An absolute `PLANNER_URL` can point to a locally built file or loopback URL. Set `SHOTS` to a private folder outside the checkout for screenshots. The runner uses fresh profiles, touch events and two viewport sizes, 820 × 1180 and 1180 × 820 CSS pixels. The two clinic cases exercise PDF and DXF. They add a wall, rotate, undo, change a material, reload, register two marks across rotation, recover from a broken file and check 25 simulated readings. A different synthetic CSV tests the insufficient-data verdict. No fit is applied. Controls below 44 CSS pixels are reported for a manual reachability review.

The exported `checkTablet(page, options)` in `check.mjs` accepts an isolated Playwright page with touch enabled. Pass `{url, kind:'PDF'}` or `{url, kind:'DXF'}`. An explicit `method:'click'` exercises pointer behavior only. The file-handler check uses the DOM File API with artificial inputs and does not test the native picker. Do not point this harness at a real project. The Files test below is required on hardware.

## Physical device setup

1. Record the candidate commit, HTML SHA-256, Pixel app commit, iPad model, iPadOS version, date and operator initials. Keep identifiers and evidence in a private approved location outside version control.
2. Open the candidate in Safari from an approved test origin with access limited to testers. Serve only static app files. Keep the same origin for the whole test so browser storage stays consistent. A Files preview is insufficient. Confirm the build, confirm Safari can save a disposable project, then use a clean project for field work. Keep the original project backup outside Safari.
3. Use a local or approved Files folder for the matching floor plan and the Pixel planner export. Do not use the full field session. Keep raw radio identifiers, dates, positions, images and customer names private. Disable orientation lock. Keep zoom at the operator’s normal setting and repeat critical taps with Safari’s bars visible.
4. Repeat the synthetic run on the actual tablet first. In portrait use **Import PDF / CAD → Sample PDF**, check 20 m sheet width, then **Review walls**. In landscape repeat with **Sample DXF**, confirming millimetres. Expect two rooms and five segments. Tap **Add wall**, touch both endpoints, rotate and undo. Set a wall to 0.18 m concrete. Apply, create the design, wait for the saved state, reload, then use **Floor plan → Edit walls** to verify it. Confirm the keyboard never blocks the action after dismissal.
5. Under **Floor plan → Import site survey** choose the sample walk. Skip the radio, preview, then match it to the first AP and preview again. Expect zero matches followed by 25, with no fit action. Rotate twice while the preview is open and check that the map, selection, results and clear action stay reachable. In a disposable project, try an unrelated JSON file, verify an error, then retry with the sample.

## Real Pixel walk on the iPad

1. Confirm the Pixel operator actually collected this walk in the same building, on the correct floor and using the same plan orientation. Record a private mapping between radio tags and placed APs. Two distant fixed marks A and B must be identifiable on both plans. Record their measured coordinates in metres. A file flag alone cannot prove measurement provenance.
2. In a separate design verify the physical scale against a second known distance. Confirm the actual AP positions, heights and bands. Record the baseline RF settings. Verify the saved design survives reload. Start with an uncalibrated copy.
3. In portrait use **Import field walk** and select the exported JSON via Files. Select the floor. Tap A, rotate to landscape, then tap B. Confirm both coordinates, correct them numerically as needed and check a third landmark away from the reference line. Stop if the overlay is reflected, shifted or scaled incorrectly.
4. Map only verified radio tags to APs. Preview the readings, inspect the largest errors and explain every exclusion. Record the total, matched, excluded, per-band counts, baseline RMSE and signed bias. Rotate back to portrait and compare the same values and selected APs. Verify that the count of matches plus exclusions equals the exported total. Compare with the independent local run using the same design, RF settings and registration.
5. **Review fit** requires at least 20 matched readings on a band. Below this count, record that the preview worked and the fit was blocked. Above it, inspect the verdict in both orientations. Record the eligible count, ten-metre block count and both held-out RMSE values. The current model needs at least 150 eligible readings, at least five blocks and a held-out improvement to claim calibration. A small clinic may have too few blocks. A displayed fit alone is not proof. Leave the fit unapplied and preserve the original settings.
6. After recording results, edit a wall in the disposable copy and confirm a stale fit cannot be applied. Reload the walk and check registration again. Clear it, reload the planner and confirm that the saved walls remain and no raw preview rows return. Save a private redacted recording or paired screenshots for each orientation. Preserve the original walk and a second independent walk for field validation.

## Evidence sheet

Copy this table outside the repo. Give each row a result of pass, fail or blocked and a private evidence reference. Record viewport emulation separately.

| Physical iPad check | Portrait | Landscape | Evidence / reason |
| --- | --- | --- | --- |
| Candidate hash and operator verified | | | |
| Native Files picker, drawing scale and layer selection | | | |
| Wall endpoints, rotation, undo, save and reload | | | |
| Invalid JSON and retry, no stale preview | | | |
| Real Pixel export, floor and A/B registration | | | |
| Radio matches, excluded rows and baseline error | | | |
| Review verdict, no automatic apply | | | |
| Stale fit blocked, clear and reload | | | |

## Starter task

Add a second viewport pair for a smaller iPad to `run.mjs`. Make dimensions configurable in `check.mjs`, exercise both orientations, and report the actual size with each result. Verify both engines with synthetic data.
