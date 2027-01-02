# Changelog

What changed for people who use the planner. Downloads are on the [release page](https://github.com/bgorzelic/openplanrf/releases).

## v0.4.0, 2027-01-02

- OpenplanRF also comes as an app for Windows, Mac and Linux, with the planner and the importer in one window. The single HTML files stay. See [Install OpenplanRF](docs/guide/install.md).
- A link can open a bundled site straight away, at one step or in 3D, for example `#open=clinic-campus&step=chk`. If you have changed that site, your copy opens. Your other projects stay as they are.
- Project cards no longer carry the "Synthetic planning example" tag.
- Two of the assistant's answers said feedback never leaves your browser. It does if you turn on the copy to the server or press Sync now, and they now say so.
- A [developer handbook](docs/handbook/README.md): your first change from zero, and how to build a small software factory. It now covers finding a bug, adding your first access point, and the whole factory from A to Z.

## v0.3.0, 2027-01-01

**New**

- Choose from eleven real indoor access points, each figure with its source.
- Open an antenna pattern file (.ant or MSI) for one band of an access point.
- Design for general data, voice handsets or asset tracking.
- Add an access point by hand: Access points, Add devices by hand, then click the plan. Remove one with Delete or from the inspector. Click one on the plan to select it. Undo reverses each step.
- Ctrl+Z or Cmd+Z undoes the last design change.
- Seating stands in stadiums, and ballpark and stadium samples.
- A public [accuracy page](docs/ACCURACY.md), with a test you can run yourself, and a list of [what is tested](docs/TESTED.md).

**Results that change**

- A new design plans for 50 clients per access point, down from 70, so it gets more access points. Projects you have saved don't change. The built-in samples are rebuilt if you haven't touched them.
- Calibration finds the best fit to your readings. Before, it could stop early with a distance slope that was too steep and predict several dB too low far from an access point. An older fit is marked out of date and not used until you fit again.
- Tilt turns the whole antenna. Before, a tilted or wall-mounted antenna kept too much signal behind it and too little to the sides of its aim. Designs with aimed antennas (stadiums, sports fields) get somewhat different levels and channels.
- A design check names any access point that sends more on its 5 GHz channel than the US limit allows with its antenna, based on 47 CFR 15.407. It is a planning check, not a compliance test. New Stadium and Historic ballpark designs send 13 dBm over the seats, not 14.
- Separate campuses no longer interfere with each other in the prediction.
- "Move 5 GHz access points off the affected channels" uses only channels your region allows.
- A device mix with every share at 0 counts as no mix. Before, every access point passed.
- An imported wall with a loss measured only at 5 GHz uses that figure, adjusted for its material, at 2.4 and 6 GHz too. Before, those bands used the general wall setting, so heavy walls looked far too light.

**Fixed**

- A tall building no longer freezes the page for most of a minute when it opens. The other floors are predicted one at a time, with a count of how many are done.
- New project opens right away. It used to build every template first.
- Closing the side panel in Deliver keeps the report or rollout chart on screen, so it can be read in full on a tablet.
- A survey reading with an empty signal or position cell is left out and named. It used to count as 0 dBm, which bent the fit.
- Survey files with quoted cells, capital column names, semicolons, tabs or decimal commas now open. Messages name the line in your file.
- A survey reading with no floor counts as on its access point's floor. An outdoor file without a floor column used to lose every row.
- An outdoor survey leaves out readings taken inside a room, and its screen now counts agreement point by point, as the report does.
- Security: a restored backup can no longer run code through the row counts of its outdoor survey.
- Auto-place no longer gives an access point a switch port that a camera already uses. A new check, with a fix, finds two devices on one port.
- The parts list prints power to 0.1 W, and the longest cable run reads the same in the parts list and the checks.
- The onboarding and channel plan lists quote names that hold commas, and a name that starts like a formula stays text in a spreadsheet.
- Security: the hosted planner takes feedback only from its own pages.
- The report's closet table counts cameras and held ports, as the PoE check does, and shows an overload above 100%.
- The report's text about reuse groups, path loss and access point models now follows the design. The ballpark and stadium reports no longer print "undefined".
- Security: text in a design file is shown as text in the report, and the report file allows no scripts.
- The importer draws scanned PDFs saved as CCITT (fax), JBIG2 or JPEG 2000 images, which came in blank before. It says so when an image on a page cannot be read.
- Building models (IFC) in feet are read with the right wall layers and storey heights.
- Spaces in a building model keep their real outline. An L-shaped corridor used to come in as a filled block, several times too large.
- The importer names walls in a building model that are curved or bent and came in as one straight block.
- Large DXF drawings (over about 60,000 lines) open instead of failing.
- The importer counts and names what it does not read in a DXF (splines, multilines, curved walls, text in block tags) and warns when the file is cut short.
- DXF: mirrored parts land on the right side, walls in scaled blocks keep their thickness, US survey feet are read as feet, the printed sheet border is left out, and one stray point no longer shrinks the plan to a dot.
- The importer no longer loses work: a drawing can be attached again to a project saved without its plan, typed room names and hand-drawn walls stay when you change a layer, switching storey asks first, a file that fails to open leaves your plan alone, and closing the tab with unsaved changes asks first.
- The importer says so, with a next step, when it finds no walls.
- On a narrow screen the importer's top bar wraps, so Save project stays in reach.
- A project file with an impossible page count is refused instead of freezing the importer.
- Undo brings back your changes after a reset or a fault from the fault demo. Faults that don't apply to the open design are switched off.
- The project list opens even when a design can't, because the browser has no 3D graphics or the project is damaged. It says what went wrong, and you can still save the project to a file.
- The planner asks before you leave a design whose last changes could not be saved.
- Duplicating a project also copies its bill of materials edits, calibration, outdoor survey and RF settings. Deleting a project removes them.
- Two tabs can hold two different projects, and reloading a tab brings back its own. A project list the browser could not save no longer replaces what another tab saved later.
- Describing a building understands written numbers such as "twenty-five" and "a hundred and two", and leaves out rooms you rule out, such as "no gym". It asks when a count is vague, such as "dozens of offices".
- RF settings saved by an older version are kept, with defaults for anything new. Before, one missing setting threw them all away.
- Restoring a backup keeps a project whose extra edits can't be read, and names what was left out. A design that could not be drawn is refused before anything is saved.

## v0.2.0, 2026-12-31

- New versions come under the GNU AGPL, version 3 only. v0.1.0 stays under Apache-2.0. Using it is still free, including for paid work.
- The planner and the importer link to their source code and license.
- The planner works the same as v0.1.0. Projects saved in v0.1.0 open as they are.

## v0.1.0, 2026-12-30

- First public release: the planner and the importer, one HTML file each.
