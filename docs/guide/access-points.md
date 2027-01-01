# Access points and channels

Open **2 Access points**.

## Place them automatically

A new project already has access points placed by rule. To change how, edit the settings and preview the result.

| Setting | Default | Effect |
|---|---|---|
| Clients per AP | 50 | Lower it for more access points in busy rooms |
| Corridor AP spacing | 25 m | Distance between access points along corridors |
| Stagger APs stacked between floors | On | Avoids placing them directly above each other |
| Refine with coverage | Off | Adds access points where 5 GHz falls below the requirement |
| Refine rounds, at most | 6 | Limits how many passes refinement makes |

1. Change a setting.
2. Select **Preview**. Dashed rings are proposed access points and crosses are ones it would remove. Nothing has changed yet.
3. Read the summary, then select **Apply** or **Clear preview**.

![Preview with refinement on: one new access point proposed at the end of the corridor](images/auto-place.webp)

In the Office sample, turning on refinement proposes one more access point, at the end of the corridor beside the weak area.

**Undo apply** reverses it. **Reset to generated design** goes back to the original placement.

## Move one yourself

- Drag it on the plan. The coverage map follows.
- Or pick it under **On this floor** and use the arrow keys: 0.5 m a press, or 2 m with Shift.

Selecting an access point opens the **Inspector**, with its channel, power, load, switch port and cable length.

## Choose a real model

A new design uses a **reference access point** with typical values. To use a real one:

1. Select an access point.
2. In the **Inspector**, pick a **Model**. Coverage, checks and the bill of materials follow.
3. To change the whole design, select **Use this model for all indoor access points**.

The list shows where each figure was read, and says "not published" where the maker's page gives none. The prediction uses the **peak antenna gain** of each band, and the power check uses the **highest power draw**. Transmit power, streams and channel width are shown but not used: makers state them in different ways. Running auto-place again puts reference access points back.

## Use an antenna pattern file

Without a file, the prediction treats an indoor antenna as even in every direction. If the maker gives you a pattern file, in **.ant** or **MSI** format:

1. Select the access point and open **Antenna pattern file** in the **Inspector**.
2. Choose the **Band** the file was measured on. An .ant file holds no gain, so type the **peak gain** from the datasheet. An MSI file brings its own.
3. Open the file. The list then says how far below or above the horizon it is strongest. A ceiling access point should say **below**. If it says above, tick **Turn the pattern upside down** and open the file again.
4. Set where its front points, if it has one. 0 is the right of the plan and 90 is down the plan.

The file stays in your design and its backups. Nothing is sent anywhere, and the planner ships with no makers' files. Ask the maker before you pass a design with their file to others.

## Plan channels

Still in **2 Access points**, scroll to the channel plan.

1. Choose the **5 GHz width** (20 or 40 MHz) and **6 GHz width** (20, 40 or 80 MHz).
2. Choose whether to **Allow DFS channels**, and how many access points keep 2.4 GHz on.
3. Read the count of same-channel pairs heard above −82 dBm. Fewer is better.

**There are two plans here.** The **design** gives each reuse group one 5 GHz channel. The **planner** gives every access point its own. Coverage, checks and RF what-if use the design. To switch them to the planner's channels, select **Use the planner's 5 GHz plan as reuse groups**.

**Channels follow US rules.** Check yours if you design for another country.

## Take the design out

- **Channel plan CSV** saves the channel for every access point.
- **Design file (JSON)** saves the whole design for other tools.

**Next:** [Read and fix coverage](coverage.md)
