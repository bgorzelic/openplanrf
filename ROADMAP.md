# Roadmap

What we want to build next. Nothing here is finished or has a date. To help with an item, open a [feature request](https://github.com/bgorzelic/openplanrf/issues/new?template=feature_request.yml) or say so on an existing one.

## Planner

- **Open imported drawings.** The importer traces walls and rooms from PDF, DXF and IFC files, but the planner can't open the result yet.
- **Load real access points.** The [profile format](engine/profiles/SCHEMA.md) is ready. Still to do: read a profile into the planner, and collect sourced profiles.
- **Share projects with a team.** Today a project is passed on as a backup file. See [what has to stay true](CONTRIBUTING.md#build-project-sharing-for-teams).
- **Narrow down a capture.** Open a Wi-Fi capture in the browser, press one button to keep only the resent data frames, and see which device sent them. The planner would then show the access point involved on the floor plan. The file stays on your computer. The idea of hiding everything but the frames that matter comes from [Keith Parsons](https://www.linkedin.com/in/keithrparsons/) and the free WLAN Pros profile for Wireshark, which does this today.
- **Channel tables for more countries.** They follow US rules today.

## Companion field app

A separate app for walking a site. It is not in this repository yet.

- **Find a device.** Pick an unknown access point or a Bluetooth device, then walk toward it while a tone speeds up and rises as the signal gets stronger. Listen only: it never connects to the device. It would also show which access points are missing from the design, and mark on the floor plan where a device was found. The idea comes from [WavHound](https://github.com/s0le0en/wavhound), an Apache-2.0 Android app by Arun Chandran.
  - Android first. iPhones and iPads don't give apps a list of nearby Wi-Fi networks, so only the Bluetooth part could work there.
  - It is for finding equipment, not people. It won't follow Bluetooth devices that change their address for privacy.
