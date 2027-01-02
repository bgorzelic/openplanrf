# Roadmap

Last changed 2027-01-02. Everything we want to build, in the order we want to build it. Nothing here has a promised date. What already works is in the [changelog](CHANGELOG.md) and on the [tested page](docs/TESTED.md).

To help with an item, open a [feature request](https://github.com/bgorzelic/openplanrf/issues/new?template=feature_request.yml) or say so on an existing one.

**The idea behind the order:** proof comes before more features. A planner is only worth using on a real job if it opens your own building, is honest about its error, and never loses your work.

## At a glance

| | What | State |
| --- | --- | --- |
| **Now** | Built already, goes into the next version | Being checked |
| | Apps you install, beside the single HTML file | In version 0.4.0 |
| | A [developer program](https://openplanrf.com/developers/), handbook and starter tasks | Live, more to come |
| | Your own drawing, from file to report | Next to build |
| **Next** | Three measured buildings, with the errors published | Not started |
| | Walk your building in Minecraft | First version built, not tried in the game |
| **Later** | More hardware, file exchange, teams, more countries | Not started, except hardware |
| | The live network beside the design | Early tries |
| **Alongside** | The field app for phones and tablets | Built in part, not released |

## Before we call it 1.0

Every row has to pass. Until then it stays a 0.x version.

| What | Passes when | Today |
| --- | --- | --- |
| Checked against real buildings | Three different buildings, at least 30 readings on each band, predictions saved before anyone measures, all readings and errors published, the bad ones too. In each building, before any calibration and with the access points' real power entered, the typical error (RMSE) is 8 dB or less and the average offset is within 3 dB. That limit is our own target, not a standard | [One floor of one building](docs/ACCURACY.md), with the power assumed: 9.8 dB at 5 GHz and 14.6 dB at 2.4 GHz |
| Your own drawing | A PDF, DXF or IFC opens in the planner with its walls, materials, rooms and scale | The importer reads them. The planner can't open the result |
| Walls you can correct | You can see and change what a wall is made of in the planner, and the coverage follows | Only in the importer |
| Your work is safe | Undo covers every change, a full browser never loses a project without saying so, and files from every earlier version open | Older files open, and a test checks it. Large projects can still fill the browser's storage |
| The math can be checked | Free space, wall, floor and antenna results match figures worked out by hand, and the planner can show that sum for any point | Tests cover part of it. The planner doesn't show the sum |
| Quick on a real plan | A 50 by 50 m floor with 150 walls and 30 access points redraws in 2 seconds on an ordinary laptop, and no step freezes the page | Not measured |
| Works in the browsers people use | The whole job, from drawing to report, in Chrome, Edge, Firefox and Safari, with the network off | A shorter job runs in three browser engines on every change |
| Nothing leaves your computer | The whole job, from drawing to report, makes no request to any outside address unless you turn on the online map | A shorter job passes, and it is tested on every change |
| Try it without a download | One click from the front page opens the planner | Passes: [open the planner](https://openplanrf.com/planner/) |
| Your design isn't locked in | A design moves to or from one other planner through an open file format | Not built |
| An honest front page | Everything it claims is released and tested, or marked experimental | Close, not finished |
| Used by other engineers | Five people outside the project plan a real or past job and tell us what broke | None that we know of |

## Now: the next version

These are built and being checked. None of them is in a download yet.

- **Shelving, racking and floor openings** count in the signal prediction.
- **An installation guide**, labels for each device, and prices you enter in the parts list.
- **What a camera sees**, drawn on the plan.
- **Areas you leave out** of the coverage target.
- **From a weak room to its fix** in one step.
- **Survey files stay with the project,** and a third known place checks that the readings line up with the plan.
- **More access points and antennas,** each figure with its source.
- **Save the building as a 3D model** with its predicted signal, for Blender and similar programs, and as a small model that stands on a table through an iPhone or iPad. Held until it has opened on a real one.
- **More sample sites:** a restaurant, a supermarket, a house of worship, an RV park and a sports park.

## Now: easy to get

- **No warning at the first start** of the Windows and Mac apps. That takes a paid signature from Apple and Microsoft.
- **Add it to the home screen** on an iPad or an Android tablet, straight from the browser.

The apps for Windows, Mac and Linux came with version 0.4.0. Every release makes the same set, and the single HTML file stays.

## Now: easy to help with

The [developer program](https://openplanrf.com/developers/) is open. It has an animated guide, a [handbook](docs/handbook/README.md) with two templates to copy (a small [software factory](docs/handbook/factory-template/README.md) and a [working agent](docs/handbook/agent-template/README.md)), and [starter tasks](https://github.com/bgorzelic/openplanrf/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22). Next:

- **Your first outside change, merged.** The [contribution terms](CONTRIBUTING.md#contribution-terms) are in force, so outside code can go in once you agree to them on your pull request.
- **A place to practice,** where a mistake costs nothing, and someone to ask.
- **How to build an add-on.**

## Now: your own building

1. **Open imported drawings in the planner.** One floor first, then doors and windows, then several floors.
2. **See and change a wall's material** in the planner, and draw a wall the importer missed.
3. **Set the scale more exactly.** Zoom while you mark the two points, hold Shift for a straight line, and check a second distance.
4. **Room for large projects.** Move projects out of the browser's small storage, and keep earlier versions you can go back to.

## Next: proof

1. **Measure three buildings:** light walls, concrete or brick, and one tall open space. Publish the readings and the errors.
2. **Show the sum.** Click a point on the plan to see power, antenna gain, distance loss and every wall crossed.
3. **Show the measured error** beside the coverage and in the report, in place of only the word "uncalibrated".
4. **Keep the page responsive.** Predict in the background, so a tall building never blocks a click.

## Next: walk your building in Minecraft

Save a building as a file, open it in Minecraft, and walk through your own house, school or office. A first version is built. Nobody has opened it in the game yet, so it isn't in the planner.

1. **The building first.** Floors, walls, doors and ceilings become blocks, and each wall material gets a block that looks like it. It is meant to work without installing a mod.
2. **Then the Wi-Fi.** Access points become lamps, and the predicted signal becomes colored glass on the floor, so you can walk from green to red.

It starts from the same rooms and walls as the 3D view, so any building in the planner would work, including one traced from a picture of a floor plan. Blocks are a meter wide, so thin walls get thicker and small rooms get tighter. It is a way to show a design, not to measure one.

_This will not be an official Minecraft product, and it is not approved by or associated with Mojang or Microsoft._

## Later: fit in with how people work

- **More real access points.** Eleven are in the download, each figure with its source. We want more makers, and real antenna pattern files.
- **Exchange a design with other planners** through an open file format. One planner is enough for 1.0.
- **Share projects with a team.** Today a project is passed on as a backup file. See [what has to stay true](CONTRIBUTING.md#build-project-sharing-for-teams).
- **Rules for more countries.** Channels follow US rules today, with radar rules for Europe. Power limits are checked for the US at 5 GHz only. Other languages come after that.
- **Curved walls.**

## Later: the live network

- **Live readings against the design.** Hold what the access points report beside what the plan predicted, and show where they differ. An early version exists. It has not been tried on real equipment.
- **Find the cause of a fault.** Open a log or a Wi-Fi capture in the browser and get the likely cause, with the lines that show it. The file stays on your computer. An early version exists, tried only on sample lines.
- **Narrow down a capture.** Press one button to keep only the resent data frames, and see which device sent them. The planner would then show the access point involved on the floor plan. The idea of hiding everything but the frames that matter comes from [Keith Parsons](https://www.linkedin.com/in/keithrparsons/) and the free WLAN Pros profile for Wireshark, which does this today.
- **Spectrum readings.** Show interference that isn't Wi-Fi. It needs a receiver, so we have not picked a way yet.

## Companion field app

A separate app for walking a site. It is not in this repository yet.

- **See the plan in the room.** Hold up a tablet and see the predicted signal where you stand, with the real reading beside it. The difference between the two is what tells you the plan is right.
- **Bring readings back.** Send a walk to the planner, which shows where the prediction was wrong.
- **Find a device.** Pick an unknown access point or a Bluetooth device, then walk toward it while a tone speeds up and rises as the signal gets stronger. Listen only: it never connects to the device. It would also show which access points are missing from the design, and mark on the floor plan where a device was found. The idea comes from [WavHound](https://github.com/s0le0en/wavhound), an Apache-2.0 Android app by Arun Chandran.
  - Android first. iPhones and iPads don't give apps a list of nearby Wi-Fi networks, so only the Bluetooth part could work there.
  - It is for finding equipment, not people. It won't follow Bluetooth devices that change their address for privacy.

## What we won't do

- Call a prediction a measurement, or hide how far off it was.
- Require an account or send your floor plan anywhere to plan a building.
- Favor one maker. Every hardware figure needs a source.
