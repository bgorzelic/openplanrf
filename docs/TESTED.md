# What is tested, and what is not

"Tested" here means a test runs on every change, or a person did it on the date given. Everything else is listed as not tested, so you can judge for yourself. Last reviewed 2027-01-01.

| Part | State | How |
|---|---|---|
| Planning math | Tested on every change | Engine tests, and pinned results for every sample building. Pinned means "the same as before", not "correct": see [ACCURACY.md](ACCURACY.md) |
| Projects saved by an earlier release | Tested on every change | Files made with v0.1.0 are opened and compared. v0.2.0 and v0.3.0 write the same format |
| Planner in Chromium | Tested on every change | Opened, dragged, backed up and restored in a real browser |
| Planner in Firefox and WebKit (Safari's engine) | Tested on every change | The [same short job](../regression/browsers/smoke.mjs) as Chromium, and the answers have to match |
| A browser without 3D graphics (WebGL) | **Designs do not open.** The project list does, and a project can still be saved to a file | Found when Firefox ran on a test machine with no screen. Most computers have WebGL, in software if there is no graphics card |
| Works offline and sends nothing | Tested on every change | The same job fails if the planner contacts any server. Address search, online maps and a connected model server do go online, only when you use them |
| Planner at phone sizes | Tried by hand on 2027-01-01 | Chromium at 390 pixels wide, every step opened. No real phone |
| Floor plans from a picture, PDF, DXF or IFC | Tested on every change | Made-up files. Few real drawings have been tried |
| The importer's screen in a browser | **Not tested** | |
| Antenna pattern files | Partly | Made-up files only. No maker's own file has been tried |
| Predicted signal against a real survey | Partly | [One floor of one building](ACCURACY.md) |
| Safari on a real Mac, iPhone or iPad; Edge; Android | **Not tested** | |
| Very large sites on an ordinary laptop | **Not measured** | |
| Paid work by someone outside the project | **None that we know of** | |

Did it work for you somewhere on the untested list, or fail? [Tell us](https://github.com/bgorzelic/openplanrf/issues/new?template=bug_report.yml), with the browser and device. That is how a row changes.
