# Troubleshooting

- [My projects are gone](#my-projects-are-gone)
- [Import found the wrong rooms](#import-found-the-wrong-rooms)
- [Coverage looks too good](#coverage-looks-too-good)
- [The numbers changed and I didn't move anything](#the-numbers-changed-and-i-didnt-move-anything)
- [Calibration is refused](#calibration-is-refused)
- [Known limits](#known-limits)
- [Keyboard](#keyboard)

## My projects are gone

They are stored per browser and per address. Open the planner in the same browser and the same way as before. If the site data was cleared, restore a [backup](projects-and-backups.md).

## Import found the wrong rooms

- **Rooms run together:** a gap in a wall is wider than a door. Close it in an image editor, or in the importer with the Wall tool.
- **Furniture became walls:** remove it from the picture, or raise **Drop marks shorter than** in the importer.
- **Sizes are wrong:** the two points or the distance were off. Import again with a longer dimension.

## Coverage looks too good

- Check the walls. An imported plan assumes drywall inside.
- Try **Block and concrete** in [RF what-if](checks-and-what-if.md#rf-what-if).
- Look at **All four** in Coverage, not only primary signal.
- Check the band. 2.4 GHz reaches further than 5 or 6 GHz.

## The numbers changed and I didn't move anything

An RF what-if scenario is probably still on. The bar at the bottom right names it. Open **RF what-if** and select **Reset to the baseline design**.

## Calibration is refused

The planner says what is missing. It needs 150 readings in 5 separate ten-metre blocks, and a fit that beats typical values. Check that the names in the `ap` column match the project. See [Survey and calibrate](survey-and-calibrate.md).

## Known limits

- Predictions are estimates until you calibrate.
- The planner's import takes one floor, as PNG or JPEG. It can't open the importer's designer export.
- Racks, shelving and vehicles are drawn but don't block signal in the model.
- Channels follow US rules. Radar rules cover the US and Europe.
- Hardware is generic. No real access point is included.
- Projects aren't shared between people. Send a project file instead.

## Keyboard

| Key | Does |
|---|---|
| `4`, `1`, `2`, `3` | Plan, 3D, Logical, Rollout |
| `T` `F` `B` `L` `R` `I` | In 3D: top, front, back, left, right, angled view |
| `0` | Fit the 3D view |
| Arrow keys | Turn the 3D view, or move the selected access point 0.5 m on the plan |
| Shift + arrow keys | Move the selected access point 2 m |
| `Esc` | Clear the selection |

Found something else? [How to report it](../../CONTRIBUTING.md).
