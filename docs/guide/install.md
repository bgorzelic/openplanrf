# Install OpenplanRF

Every version is the same planner. Pick by how you want to open it.

| You have | Use |
|---|---|
| An iPad, a phone, or a computer you can't install on | [Open the planner](https://openplanrf.com/planner/) in the browser. Nothing to download |
| Any computer, and you want one file that works offline | [openplanrf-planner.html](https://github.com/bgorzelic/openplanrf/releases/latest/download/openplanrf-planner.html), 4 MB. Save it, then open it in a browser |
| Windows, a Mac or Linux, and you want an app | The table below. It holds the planner and the importer |

An iPad can only save the HTML file, not run it as an app. Open the planner in the browser there instead.

## The app

| System | Download |
|---|---|
| Windows | [Setup program](https://github.com/bgorzelic/openplanrf/releases/latest/download/openplanrf-windows-x64-setup.exe), or a [zip](https://github.com/bgorzelic/openplanrf/releases/latest/download/openplanrf-windows-x64.zip) that needs no setup |
| Windows on ARM | [Setup program](https://github.com/bgorzelic/openplanrf/releases/latest/download/openplanrf-windows-arm64-setup.exe) or [zip](https://github.com/bgorzelic/openplanrf/releases/latest/download/openplanrf-windows-arm64.zip) |
| Mac with an Apple chip | [Disk image](https://github.com/bgorzelic/openplanrf/releases/latest/download/openplanrf-mac-arm64.dmg) or [zip](https://github.com/bgorzelic/openplanrf/releases/latest/download/openplanrf-mac-arm64.zip) |
| Mac with an Intel chip | [Disk image](https://github.com/bgorzelic/openplanrf/releases/latest/download/openplanrf-mac-x64.dmg) or [zip](https://github.com/bgorzelic/openplanrf/releases/latest/download/openplanrf-mac-x64.zip) |
| Debian, Ubuntu | [.deb](https://github.com/bgorzelic/openplanrf/releases/latest/download/openplanrf-linux-amd64.deb) |
| Fedora, openSUSE | [.rpm](https://github.com/bgorzelic/openplanrf/releases/latest/download/openplanrf-linux-x86_64.rpm) |
| Other Linux | [AppImage](https://github.com/bgorzelic/openplanrf/releases/latest/download/openplanrf-linux-x86_64.AppImage) or [tar.gz](https://github.com/bgorzelic/openplanrf/releases/latest/download/openplanrf-linux-x64.tar.gz). Make the AppImage executable and open it, or unpack the tar.gz and run `openplanrf.sh` |

The app is larger than the file, because it brings its own browser engine. It contacts no server unless you use address search, online maps or a model server. It does not update itself: **Help, Check for a newer version** opens the release page.

Projects in the app are separate from projects in your browser. To move them, use **Back up** in one and **Restore** in the other. See [Projects and backups](projects-and-backups.md).

## The warning on first start

The app is not signed with a paid Apple or Microsoft certificate yet, so your system warns you once. Compare the file with `SHA256SUMS.txt` on the [release page](https://github.com/bgorzelic/openplanrf/releases/latest) if you want to be sure of it.

- **Mac:** open the app once and close the warning. Then go to **System Settings, Privacy & Security** and select **Open Anyway**.
- **Windows:** select **More info**, then **Run anyway**.

## Host it yourself

[openplanrf-web.tar.gz](https://github.com/bgorzelic/openplanrf/releases/latest/download/openplanrf-web.tar.gz) holds the planner, the importer and the licenses. Put them on any web server. There is no server part.
