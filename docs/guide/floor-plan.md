# Bring in a floor plan

| You have | Do this |
|---|---|
| PNG or JPEG | [Import it in the planner](#import-a-picture) |
| PDF, DXF or IFC | [Turn it into a picture with the importer](#from-pdf-dxf-or-ifc), then import that |
| DWG | Export DXF from your CAD tool first |
| No drawing | Use a scenario or a description: [Your first design](first-design.md) |

You need one dimension you trust, such as a wall length from the drawings.

## Import a picture

Try it first with the [practice floor plan](practice-floor-plan.png), which is 24 m wide.

1. On the projects page, select **Import floor plan** and choose the file.
2. Click both ends of a known dimension. On the practice plan, click the two ends of the line marked 24.0 m. Use the longest one you have: a small click error matters less over a long distance.
3. Type the distance, pick metres or feet, and select **Detect walls & rooms**.
4. Compare the numbered rooms with your drawing. The practice plan gives 21 walls and 8 rooms.
5. Under **What is each room?**, choose a type for each. The first answers are guesses, and the type decides where access points go.
6. Select **Create project**.

![Import window: eight numbered rooms on the plan and a type chosen for each](images/import-rooms.webp)

The planner places access points and predicts coverage.

![The imported plan as a project, with eight access points and its coverage map](images/import-result.webp)

### What to know

- **Walls are assumed.** Inside walls start as drywall and outside walls as brick. Concrete, metal or lead-lined walls will make the prediction too optimistic.
- **One floor at a time.** If you set **Floors** above 1, every floor repeats the same plan.
- **The picture isn't kept.** The project stores walls and rooms, not your image. Keep the original.
- **Clean drawings work better.** Crop title blocks, and hide furniture and text if you can.

## From PDF, DXF or IFC

The importer is a separate app. It reads these files, but the planner can't open its designer export yet. The working route is to save the page as a picture.

1. Open the importer.
2. Select **Open plan** and choose your file. For a PDF, choose the **Page**. A higher **Resolution** helps with thin lines.
3. Use **Rotate 90°** and **Crop** if needed.
4. In the panel on the right, under Rooms, select **Plan PNG for OCR**. It saves a clean picture of the page, named `<plan>-for-ocr.png`.
5. Import that picture in the planner, as above.

Wall materials and room names from the drawing don't carry over this way.

## What else the importer does

Use the importer on its own to measure a drawing, tidy its walls or export its geometry.

![The importer with a scaled plan, detected walls and eight named and measured rooms](images/importer.webp)

1. **Set the scale.** Press `S`, click two points, type the distance and press Enter. DXF and IFC take their scale from the file's units; check the plan size it shows.
2. **Detect walls.** Adjust the sliders until the preview follows your walls, then select **Apply detected walls**. Draw missing walls with `W` and erase with `E`.
3. **Detect rooms.** Raise **Close door gaps under** if rooms run together.
4. **Name rooms.** **Name rooms from text** uses text in the file. **Read room names (OCR)** reads it from the picture and needs the scale set first.
5. **Set wall materials.** Click a wall, then a material.
6. **Save or export.** **Save project** keeps a `.plan.json` you can reopen. **Export to designer** writes rooms and walls in metres for your own tools ([file format](../../importer/SCHEMA.md)).

Two sample IFC buildings are in [examples](../../examples/README.md). The duplex apartment opens with 51 walls and 10 named rooms.

**Next:** [Access points and channels](access-points.md)
