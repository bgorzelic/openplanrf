# Example IFC projects

Real building models used to exercise the CAD/IFC importer. They are here so a beta tester can
open a genuine coordination model without supplying a customer file. They are **inputs to the
plan importer only**: nothing in these files describes Wi-Fi, and no coverage result derived from
them is a site survey.

Both files are redistributable under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
They are copied unmodified from the source repository. Access date for both: **2026-11-07**.

| File | Source | Attribution (required) | SHA-256 |
|---|---|---|---|
| `ifc/duplex-apartment.ifc` | [Community-Sample-Test-Files, IFC 2x3 / Duplex Apartment](https://github.com/buildingsmart-community/Community-Sample-Test-Files/tree/main/IFC%202.3.0.1%20(IFC%202x3)/Duplex%20Apartment) | BSI (2020) “Duplex Apartment Test Files,” buildingSMART International, and the GitHub URL above. | `b347a2c8aa8fff6db896a4417a9c50c22ac0ccd7c5cfc22b99b8d29336c606ed` |
| `ifc/clinic-architectural.ifc` | [Community-Sample-Test-Files, IFC 2x3 / Medical-Dental Clinic](https://github.com/buildingsmart-community/Community-Sample-Test-Files/tree/main/IFC%202.3.0.1%20(IFC%202x3)/Medical-Dental%20Clinic) | BSI (2020) “Medical-Dental Test Files,” buildingSMART International, and the GitHub URL above. | `2ac970ce065ecac4e0c9e5f453a257169e90d0067f419b7e33533a64ef837880` |

The source README for each dataset states the files were originally provided under a Creative
Commons licence and are redistributed under the same licence. Attribution wording above follows
the source README's requested form. No changes were made to either IFC file.

## What each model exercises

- **Duplex Apartment** — two-storey residential model, IFC2X3, metres, `IfcSpace` room names,
  walls, doors and windows. It is the “hello world” coordination model and the smallest useful
  whole-building fixture.
- **Medical-Dental Clinic** — larger two-storey clinical building, IFC2X3, real building with
  information redacted by the publisher. It exercises a model with many spaces, a footing storey
  and elements without a building storey, so importer warnings are visible rather than hidden.

## Using them

Open the importer (`importer/plan-import.html`) and choose **Open drawing** → the `.ifc` file. The
importer runs entirely in the browser. Nothing is uploaded.

## Adding another fixture

Only add a model when all of the following are true:

1. The licence permits redistribution, and the licence is named in this file.
2. The attribution the source asks for is reproduced here.
3. The file contains no customer or private building data.
4. The access date and SHA-256 are recorded.

If a source's terms are unclear, do not add it. A fixture we cannot attribute is worse than no
fixture.
