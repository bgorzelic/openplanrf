# Plan importer file formats

Written 2026-10-30. Code: `src/project.mjs` (`serializeProject`, `parseProject`, `toDesigner`); tests in `tests/project.test.mjs`.

All plan coordinates are **image pixels** of the working image, i.e. the plan after render, rotation and crop. Origin is the top-left corner, x to the right, y down. Pixel (x, y) covers [x, x+1] x [y, y+1], so wall end points and polygon corners can be fractional.

## 1. Project file: `openplan-wlan/plan-import`, version 1

Saved as `<plan>.plan.json`. Reproduces the import: plan image (optional), scale, detection settings, walls, raster walls and rooms.

```jsonc
{
  "schema": "openplan-wlan/plan-import",
  "version": 1,
  "savedAt": "2026-10-30T12:00:00.000Z",
  "source": { "name": "level-2.pdf", "kind": "pdf", "page": 1, "pageCount": 1, "dpi": 150 },
  "image": {
    "width": 1650, "height": 1275,          // working image size in px
    "rotation": 0,                          // extra clockwise rotation applied after render: 0, 90, 180, 270
    "crop": null,                           // or {x, y, w, h} in px of the rotated render
    "dataUrl": "data:image/png;base64,..."  // optional; null when the user unticks "Embed the plan image"
  },
  "scale": {
    "metresPerPixel": 0.0649,               // null = unscaled
    "points": [[495.1, 432.0], [623.0, 432.0]], // the two reference points, px
    "distance": 8.3, "unit": "m"            // the typed reference distance and its unit ("m" or "ft")
  },
  "detection": { "inkMode": "auto", "threshold": 175, "contrast": 15, "minComponentPx": 75, "minWallLenPx": 45, "closeRadiusPx": 0, "mergeTolPx": 3, "gapTolPx": 5,
                 "residualMinPx": 12, "doorGapM": 1.2, "doorGapPx": 24, "minRoomAreaM2": 4, "minRoomAreaPx": 3375 },
  "walls": [
    { "id": "w12", "a": [493.0, 299.0], "b": [493.0, 430.0], "thicknessPx": 5.7, "material": "drywallPartition", "origin": "detected" }
  ],
  "rasterWalls": { "encoding": "rle-rows-v1", "width": 1650, "height": 1275, "runs": [412, 880, 6, 413, 879, 7] },
  "rooms": [
    { "id": "r40", "name": "Classroom 241", "archetype": "classroom", "polygon": [[496, 299], [617, 299], [617, 429], [496, 429]], "areaPx": 13104, "areaM2": 55.21 }
  ],
  "exportOptions": { "campus": "N", "building": "A", "floor": 1, "floorHeightM": 4 }
}
```

Field notes:

- `detection.inkMode` (added 2026-12-22): `auto`, `fixed` (gray below `threshold`) or `adaptive` (differs from the local mean by more than `contrast` gray levels, lighter ink on a dark page). Files without it load as `auto`, which keeps the fixed cut unless the page is darker than the cut or the cut finds nothing as long as a wall.
- `walls[].a`, `walls[].b`: centre-line end points in px, at any angle (diagonal walls are vectorised since 2026-10-30). `thicknessPx` is the full wall thickness. `origin` is `detected`, `drawn` or `cad`.
- Optional wall fields (added 2026-10-30, carried through save/load unchanged): `layer` (CAD layer or IFC type), `role` (`wall`, `window`, `door`), `materialSource` (`layer-guess`, `ifc-material`, `role-guess`, `user`), `thicknessSource` (`polyline width`, `paired parallel lines`, `single line: default thickness`, `IFC body footprint`), `layers` (IFC material layers `[{name, material, thicknessM}]`, material = P.2040 key or `air`), `lossModel` (`measured` or `p2040`, the user's choice for the export), `name`.
- `walls[].material`: a key of `P2040` or `EMPIRICAL_5GHZ` in `../engine/src/materials.mjs` (the key sets do not collide). Default `drywallPartition` (10.1 dB at 5 GHz, iBwave 2018, one vendor source). Unknown keys are kept on load and shown as "unknown material".
- `rasterWalls`: wall pixels the vectoriser could not explain as horizontal or vertical runs (mostly diagonal walls). Row run-length encoding: a flat array of triples `[y, x, length, ...]`. `null` when there are none. Width and height must match `image`.
- `rooms[].polygon`: outer boundary, simplified (Douglas-Peucker, 1.5 px); holes are not stored. `areaPx` is the detected pixel count (or the sum of the parts after a merge), not the polygon area. `areaM2` is written for convenience as `areaPx * metresPerPixel^2` and is ignored on load (it is recomputed from the scale).
- `rooms[].nameSource` (optional): `pdf-text` (PDF text layer), `cad-text` (DXF TEXT/MTEXT), `ifc-space` (IfcSpace Name/LongName) or `user`.
- `textLayer` (optional): text positions in working-image px, `[{str, x, y}]`, from the PDF text layer or DXF TEXT/MTEXT, so names can be re-derived after reload.
- `source.kind` may be `pdf`, `image`, `dxf` or `ifc`. For CAD the working image is a rendering of the drawing and `scale.metresPerPixel` comes from the drawing units (no reference points).
- `rooms[].archetype`: one of `classroom, auditorium, gym, cafeteria, library, office, corridor, storage, other`. Unknown values load as `other`.
- Loading rejects: a different `schema`, a `version` newer than the importer, non-integer image size, walls without two `[x, y]` points or with `thicknessPx <= 0`, rooms with fewer than 3 points, raster size mismatch.
- `cad` (optional, added 2027-01-01): how a DXF or IFC drawing was read, `{unitM, storey, frame: {res, x0, y1, pad}, layers: [{name, role, include, material, materialSource}]}`, so that the drawing can be attached again. Ignored when it makes no sense.
- `source.page` and `source.pageCount` must be whole numbers from 1 to 10000 (checked since 2027-01-01).
- If `image.dataUrl` is null, the importer asks for the source file and re-renders it with the stored page, dpi, rotation and crop; it warns if the resulting size differs.

Versioning: bump `version` for any change an older importer would misread; `parseProject` refuses newer versions instead of guessing.

## 2. Designer export: `openplan-wlan/designer-rooms`, version 1

Saved as `<plan>.designer.json`. Metres only; refused while the plan is unscaled. Rooms match the campus model room format in `explorer/model.json`:

```jsonc
{
  "schema": "openplan-wlan/designer-rooms", "version": 1, "units": "m",
  "source": { "name": "level-2.pdf", "page": 1, "metresPerPixel": 0.0649 },
  "floorHeightM": 4,
  "rooms": [
    { "campus": "N", "building": "A", "floor": 1, "name": "Classroom 241", "archetype": "classroom",
      "box": [32.17, 0, 19.39, 7.85, 4, 8.43],      // [x, y, z, w, h, d]
      "polygon": [[36.13, 19.39], [37.49, 19.39]],   // true outline in metres (x, z)
      "rectangular": false,                          // true when the outline fills its box
      "areaM2": 55.21 }                              // detected floor area
  ],
  "walls": [ { "id": "w12", "a": [32.0, 19.4], "b": [32.0, 27.9], "thicknessM": 0.37, "material": "drywallPartition", "role": "wall",
               "lossModel": "measured", "lossDb": { "2.4": null, "5": 10.1, "6": null },
               "layer": "A-WALL", "layers": [ { "name": "Gypsum Wall Board", "material": "plasterboard", "thicknessM": 0.0125 } ] } ],
  "notes": ["45623 px of raster (non-orthogonal) walls are not exported; draw them as vector walls to include them."]
}
```

**Box convention.** An earlier spec described the box as `[x0, y0, z0, x1, y1, z1]`. The campus model actually stores origin plus size: `explorer/src/app.js` reads `x1 = box[0] + box[3]` and `z1 = box[2] + box[5]`, and `explorer/model.json` has rooms such as `A101: [0, 0, 0, 8, 4, 8]` and `A201: [0, 4, 0, 8, 4, 8]`. The export follows the file: `box = [x, y, z, w, h, d]` with y up.

- Plan x maps to model x and plan y maps to model z, both times `metresPerPixel`, from the room's bounding box.
- `y = (floor - 1) * floorHeightM` and `h = floorHeightM` (default 4 m, the campus model's `floor_h`).
- The box is the bounding box of the outline, kept for explorer compatibility; a non-rectangular room (for example rooms in an angled wing) exports larger than it is. `polygon` (renamed from `footprint` on 2026-10-30) and `areaM2` carry the real shape and area. Whether the campus-3d loader tolerates the extra keys has not been tested; strip them if it does not.
- `walls[].lossDb` is the loss per crossing (dB, normal incidence) under `lossModel`: `measured` = the iBwave 2018 partition figure at 5 GHz only (other bands `null`); `p2040` = ITU-R P.2040 idealised slab (multi-layer when `layers` is present). Default is `measured` where a measured figure exists (P.2040 idealised slabs understate real stud partitions several-fold), otherwise `p2040`. `role` `door`/`window` segments overlap their host wall; a consumer should use them instead of the wall over their length.
- CAD sources add `source.cadFrame = {x0, y1, padM}`: model x = CAD x - x0 + padM, model z = y1 - CAD y + padM (metres; CAD y is up, plan z is down).
- Coordinates are relative to the plan's top-left corner. Placing the floor within a campus (`buildings.*.pos`) is left to the designer.
- Walls are vector walls only; raster walls are counted in `notes`.

## 3. OCR of room names (added 2026-10-30)

Room names come from up to three sources. Where two read the same label, the PDF text layer wins: OCR items whose box covers a PDF text item are dropped. Code: `src/ocr.mjs`, `src/ocr-browser.js`, `tools/ocr-mac.swift`.

- **PDF text layer** (`nameSource: "pdf-text"`). Exact, but many scanned plans carry only room numbers there.
- **Tesseract in the browser** (`"ocr-tesseract"`). Click **Read room names (OCR)**. The engine is tesseract.js 7 (Apache-2.0, unmodified): its worker, its SIMD-LSTM core with the wasm inlined, and the English LSTM model `4.0.0_best_int` from `@tesseract.js-data/eng`. All three are embedded in `plan-import.html` as inert base64 blocks, about 9 MB. They are decoded only on first use; nothing is fetched. The page reads only inside room outlines, with walls painted out, and upscales 2x when labels are under 12 px tall. Each detected room gets a proposal with the lowest OCR confidence used; under 70 is marked LOW. Accept or reject per room, or accept all.
- **Apple Vision helper** (`"ocr-vision"`, macOS, usually the most accurate):
  1. Click **Plan PNG for OCR**. This saves the working image (after rotate and crop) at 1x.
  2. Run `swift tools/ocr-mac.swift plan-for-ocr.png > ocr.json`. For repeated use, compile it once with `swiftc -O tools/ocr-mac.swift -o ocr-mac`. Options: `--upscale N` (default 2; boxes are mapped back to input pixels).
  3. Click **Import OCR results (JSON)**.

  The format is `[{"text": "Classroom", "confidence": 0-100, "box": [x, y, w, h]}]`, in pixels of the PNG, origin top-left. Any tool that writes this format can be imported.
