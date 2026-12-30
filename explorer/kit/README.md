# Model kit

Every 3D object in the Physical view is built by `kit.py`, so the models are ours, under the repository licence, and can be rebuilt. The network equipment is generic: no vendor's product, face plate or logo is copied.

```bash
python3 -m venv .venv && .venv/bin/pip install bpy scipy scikit-image   # Blender 5.x as a Python module
.venv/bin/python "$PWD/kit/kit.py"                                      # from explorer/: writes src/kit-data.js
node kit/export.mjs clinic-campus /tmp/clinic                           # one sample site and its predicted field
.venv/bin/python "$PWD/kit/hero.py" /tmp/clinic out.png --look night --shell --w 1920 --spp 64
```

`cars.py` holds the three car bodies and is run by `kit.py`. Trees and hedges are separate, because they are pictures instead of meshes:

```bash
.venv/bin/python "$PWD/kit/trees.py"                                    # writes src/tree-data.js, about a minute; also needs pillow
```

`src/surface-data.js` holds four ground and wall photographs from polyhaven.com (CC0: `sparse_grass`, `asphalt_02`, `concrete_wall_008`, `concrete_pavers`), cut to 512 px WebP, with the mean linear colour of each so the page can tint them. Buildings, roads and sky are drawn by `src/outside.js` without any model.

The hospital campus has its own scene, with every floor and glass fronts:

```bash
node kit/export-campus.mjs /tmp/campus
.venv/bin/python "$PWD/kit/campus.py" /tmp/campus out.png --w 1920 --spp 28 --assets ASSETS   # --view hero, high or close
```

`ASSETS` is a folder that is not in this repository. It holds CC0 files from polyhaven.com: `tex/NAME_diff.jpg`, `_nor.jpg` and `_rough.jpg` at 2k for `asphalt_02`, `concrete_pavers`, `concrete_floor_02`, `concrete_wall_008` and `sparse_grass`, and `island_tree_02.glb`, `shrub_03.glb` and `shrub_04.glb`. Blender cannot read GLB files packed with meshopt or WebP, so unpack those first. Without `--assets` the scene renders with plain materials and no trees. The helicopter and the town are our own shapes. The town is scenery, not a real place.

`src/furnish.js` decides which model stands where, from the same room marks the plan draws. `hero.py` draws access points about three times life size, and its signal is the engine's prediction (uncalibrated).
