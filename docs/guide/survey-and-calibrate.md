# Survey and calibrate

The planner uses real readings in two separate ways:

| | Calibrate | Outdoor survey |
|---|---|---|
| For | Indoor readings | Outdoor readings |
| Does | Fits the model to your building | Compares readings with the model |
| Changes predictions | Yes, once you apply it | No |

Both read CSV files, so readings can come from any survey tool. Files stay on your computer.

## Calibrate indoors

You need a project whose access points match the ones you measured: same places, same names.

1. Open **More tools**, then **Calibrate**.
2. Select **Download template** and fill it in:

   | Column | Content |
   |---|---|
   | `x_m`, `y_m` | Position on the plan in metres |
   | `floor` | Floor number |
   | `band` | Band in GHz, such as 5 |
   | `rssi` | Measured level in dBm |
   | `ap` | Access point name in the project, such as `N-A1-AP-01` |

3. Select **Choose CSV**.
4. Compare the rows. **Held-out blocks** is the one that matters: it tests the fit on areas the fit never saw.
5. If the planner accepts the fit, select **Apply to this design**.

![Calibrate after loading 192 invented readings, with the error before and after fitting](images/calibrate.webp)

*Invented readings, to show the screen. They say nothing about accuracy.*

The planner calls a design calibrated only when all of these hold:

- at least 150 readings,
- from at least 5 different ten-metre blocks,
- at least 20 readings in a band before it fits that band,
- a lower error than typical values on the held-out blocks.

### Get readings worth using

- Cover the whole floor, including the weak areas. Readings beside access points teach the model little.
- Use one device, held the same way, and write down which.
- Put positions on the plan carefully. A reading in the wrong room is worse than none.

### After applying

- Calibration covers indoor paths only.
- If you change the design or the RF settings, the calibration goes stale and predictions return to typical values. Load your readings again, or undo the change.
- **Remove calibration** returns to typical values.

## Compare an outdoor survey

Try it with the **Community clinic campus** sample:

1. Open the project and select **Outdoor survey** at the top.
2. Select **Load sample**.

![Outdoor survey with the synthetic clinic readings: 70 readings and 2.8 dB error](images/outdoor-survey.webp)

You get the share of readings above the threshold, and the error by area and by reading. The sample shows an error of 2.8 dB because its readings were made from the model itself plus noise. Expect more on a real site.

For your own survey, fill in **CSV template** and load it with **Import survey**. **Export point data** and **Build report** save the results.

**The map is optional and goes online.** **Load map context** sends the site coordinate you typed and requests map tiles. The panel says readings, access points and floor plans are not sent. Without it, everything stays on your computer.

The other two outdoor samples are described in [Outdoor examples](../OUTDOOR-EXAMPLES.md).

**Next:** [Report and materials](deliver.md)
