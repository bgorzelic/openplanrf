# How accurate are the predictions?

Short answer: **good for comparing designs, not proven for absolute signal levels.** Before you rely on a level in dBm, measure your most common walls, calibrate to readings from that building, and do a validation survey after the install.

This page shows what we have measured so far. It is not much, and we would rather say so.

## What we have checked

One floor of one building: a university building in Karlstad, Sweden. 60 measured points and 13 access points, from a public data set ([Coverage@CS-KAU](https://doi.org/10.5281/zenodo.22681162), CC BY 4.0). We drew the walls from the published plan, ran the planner's own engine, and compared it with the readings.

| | 2.4 GHz | 5 GHz |
|---|---|---|
| Readings compared | 142 | 220 |
| Typical error with default settings (RMSE) | 14.6 dB | 9.8 dB |
| Average offset, predicted minus measured | +12.0 dB | +5.6 dB |
| Typical error once that offset is removed | 8.3 dB | 8.1 dB |
| Typical error after calibrating, on areas left out of the fit | 7.9 dB | 7.9 dB |

How to read it:

- **The defaults were too optimistic there.** The data set doesn't give the access points' transmit power, so we assumed 20 dBm. Part of the offset may be that guess.
- **An error of 8 dB is large.** A spot predicted at -67 dBm could easily measure -75. Leave margin.
- **Calibrating fixed the offset, and little else** in this building.
- **One building proves nothing about yours.** We have not changed the default settings to suit this one.

Run it yourself: `node engine/bench/bench.mjs`. The method, the assumptions and the data are in [engine/bench](../engine/bench/README.md). A test holds these figures, so a change to the radio math can't move them unnoticed.

## Checking the math by hand

Put one access point in an open room and compare with free space. **The planner will show more loss than free space, on purpose.** Both start at the same level one meter away. After that the planner loses 9 dB each time the distance doubles, where free space loses 6, to allow for furniture and people (an exponent of 3, in the ITU-R P.1238 office range).

| 5 GHz path loss | 1 m | 2 m | 4 m | 8 m | 16 m |
|---|---|---|---|---|---|
| Free space | 47 dB | 53 dB | 59 dB | 65 dB | 71 dB |
| Planner, no walls | 47 dB | 56 dB | 65 dB | 74 dB | 83 dB |

Walls and floors are added on top. Calibrating to a survey fits the exponent to your building. [KNOBS.md](KNOBS.md) lists every setting.

## What we have not checked

- A survey of our own, with known access points, power and wall materials
- 6 GHz
- Hospitals, warehouses, schools, homes, stadiums and outdoor sites
- Signal between floors
- Walls and materials one at a time

Until a building type has been measured, treat the planner's figures for it as estimates.

## What helps most

Readings from a building you have permission to share, with each access point's position, height, model and transmit power. [CONTRIBUTING.md](../CONTRIBUTING.md#share-survey-readings) has the format and what to remove first. We will publish the result here whether it flatters us or not.
