# Synthetic outdoor project examples

The project picker seeds three editable outdoor examples on first use. When the examples change, copies nobody has edited are updated in place; edited ones are kept and the new version is added beside them. They are generated from local geometry, carry no site coordinates, and use `REF-*` hardware placeholders. They are planning demonstrations, not measured surveys, engineered construction plans, or product recommendations.

## School athletics campus

Demonstrates a small school and its grounds: classrooms, library, cafeteria and gym, with a courtyard, visitor parking, a basketball court and a practice field. Use it to review coverage-zone sizing and identify where a walk test should sample the field edges, entrances and parking rows. Switches in the main IT room, a wall cabinet by the office, the field house and the concession stand keep every cable run within the model's limit.

## Distribution yard

Demonstrates a distribution centre (racking hall, cold store, pick and pack, docks, offices) with a loading apron, truck staging yard, vehicle gate and staff parking. Racking, pallets and trailers are drawn but add no loss to the prediction. Use it to discuss loading-bay obstruction, changing vehicle positions, roaming along a gate-to-dock route, and where a fixed wireless backhaul might be evaluated. The project does not yet calculate a PtP/PtMP link budget or claim a mesh path is viable.

## Community clinic campus

Demonstrates a small clinic (exam and procedure rooms, X-ray, lab, waiting room, pharmacy) with a patient drop-off, visitor parking, a healing garden and an ambulance bay. The X-ray room's lead lining is an assumed 30 dB. Use it to review service-area priorities and separate public, staff and operational coverage requirements. It is not a healthcare compliance design.

## How to use these examples

- Open **All projects** and choose one of the three synthetic outdoor examples. The examples are also available as templates under **New project**.
- Use the Outdoor survey workspace to import local point readings. The bundled scenarios contain no measured RSSI or geographic coordinates.
- To try the import, use the sample for the example you opened: `docs/samples/outdoor/school-grounds.csv`, `distribution-yard.csv` or `clinic-campus.csv`. They are **synthetic**: each RSSI is the model's own prediction at that point plus seeded noise, so the error statistics they produce say nothing about accuracy. They are marked `SYNTHETIC` in the file and the notes column. Regenerate with `node scripts/gen-outdoor-samples.mjs`.
- Replace each reference AP profile with an identified product and sourced datasheet/FCC filing before treating a design as an equipment bill.
- Confirm mounting height, antenna pattern, transmit power, channel availability, local rules, cable/path feasibility and environmental limits for the actual site.
- For 6 GHz, confirm the device operating category and any required AFC authorization for the site. The scenarios do not perform that regulatory validation.
- The current model uses an outdoor propagation estimate. It does not perform terrain-profile, Fresnel-clearance, diffraction, interference-coordination, fade-margin, availability, or throughput calculations for PtP/PtMP/mesh backhaul.

## Survey collection guidance reference

The in-app checklist adapts general Wi-Fi site-survey practices: use a repeatable route, keep collection pace consistent, sample around obstacles and high-interest areas, revisit anomalies, and separate runs after material network or physical changes. This guidance is not an equipment-specific claim. Reference reviewed 2026-11-07: [Survey Best Practices](https://help.sidos.com/survey-best-practices).
