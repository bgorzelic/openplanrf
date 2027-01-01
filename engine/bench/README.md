# Accuracy bench

Scores the engine's predicted signal against levels measured in real buildings.

```
node engine/bench/bench.mjs            # table
node engine/bench/bench.mjs --json
node engine/bench/bench.mjs my-site.json   # a site that cannot be shared stays outside the repo
```

Run it before and after an RF change and put both tables in the pull request. `engine/tests/bench.test.mjs` holds the current figures, so a change that moves them fails until they are recorded again on purpose.

| Column | Meaning |
| --- | --- |
| shipped | RMSE of the default settings, the same formula the heatmap uses |
| bias | Mean of predicted minus measured. It moves with the assumed AP power |
| spread | RMSE once the bias is removed. It does not depend on the assumed AP power, so compare this one first |
| calibrated | Path-loss exponent, wall scale and level fitted by `calibrate.mjs`, scored on areas left out of the fit |
| level per AP | Default settings plus one level per access point, also scored on areas left out |

Do not tune the default settings to one building: a fit from one building can make another one worse.

## Coverage@CS-KAU, floor 4

University building in Karlstad, Sweden: 60 measured points, 13 access points, 142 levels at 2.4 GHz and 220 at 5 GHz.

- **Source:** N. Bouzar, G. Caso, L. De Nardis, A. Cardone, M. Neri, A. Brunstrom, M.-G. Di Benedetto, "Coverage@CS-KAU: A Dataset of Coverage Measurements Across Indoor Environments, Propagation Scenarios, and Radio Access Technologies", https://doi.org/10.5281/zenodo.22681162 (accessed 2026-12-26).
- **Licence:** [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). It covers `coverage-cs-kau/site.json`, not the code.
- **Changes made:** walls and windows were taken from the plan's CAD layers and reduced to centre lines, access points were read off the plan and renamed AP1 to AP13, and the scans were averaged to one level per access point and band.

What the data does not say, and what was assumed:

- **AP power, model and height** are not given: 20 dBm EIRP and 2.8 m are assumed. The laptop is taken to be 1 m up.
- **Band** is not in the files. It is inferred from the last digit of the MAC address. Four access points are drawn with both radios on 5 GHz, so only their main 5 GHz radio is used. The map may not match the day of the measurements: AP12 reads about 27 dB low at 2.4 GHz, so that radio may have been on 5 GHz too.
- **Scale:** 2.4 m per small office, which agrees with the room areas printed on the plan. The metre grid on the access point map is about 6% different.
- **Wall materials** are not given, so walls take the engine's default loss. Doors are left out.
- Only readings heard in at least 8 of 10 scans count, so links too weak to hear are not scored. Access points on other floors are left out.

To rebuild `site.json`, download both zip files, then:

```
pip install pdfplumber
cd engine/bench/coverage-cs-kau
python3 extract.py Measurement_Map.pdf > plan.json
node build.mjs plan.json <unzipped Measurements folder> > site.json
```
