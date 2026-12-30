# Access points and channels

Open **2 Access points**.

## Place them automatically

A new project already has access points placed by rule. To change how, edit the settings and preview the result.

| Setting | Default | Effect |
|---|---|---|
| Clients per AP | 70 | Lower it for more access points in busy rooms |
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
