# Vendor profile format (`openplan-wlan/vendor-profile`, version 1)

One JSON file per hardware model, in `engine/profiles/<vendor-slug>/<model-slug>.json`. The engine designs against whichever profile is loaded. Rule: **every number carries a source**; a value that is not published is `null` with a note, never a guess.

## Value object

Every measured or specified field is an object:

```json
{ "value": 5.3, "source": "fcc-ant", "note": "peak gain, 5 GHz UNII-1 to UNII-3, highest of the listed antennas" }
```

- `value`: the number or string, or `null` if not published.
- `source`: an `id` from the top-level `sources` list, or `null` when `value` is `null` or the value is an explicit assumption.
- `quote`: the words in the source that hold the figure. `tools/verify-profile.mjs` checks that the quote is in the page and every number of the value is in the quote.
- `where`: for a figure read from a table that gives no sentence to quote, the place in the source. Used instead of `quote`, only with a source marked `"checkedBy": "eye"`.
- `note` (optional): what exactly the figure is (per chain or total, conducted or EIRP, which sub-band), or why it is missing.
- `assumed: true` (optional): the value is a labelled assumption, not a vendor or regulator figure.

## AP profile

```json
{
  "schema": "openplan-wlan/vendor-profile", "version": 1, "kind": "ap",
  "vendor": "Vendor legal or brand name", "model": "Model name as sold", "family": "Series name",
  "hardwareVersion": { "value": null, "source": null, "note": "revision letter or number, when the maker sells more than one under the same name" },
  "skus": [{ "value": "US SKU", "source": "ds", "note": "regulatory domain" }],
  "generation": "Wi-Fi 7 | Wi-Fi 6E | Wi-Fi 6",
  "placement": "indoor | outdoor",
  "antenna": {
    "type": { "value": "internal omni | internal directional | external", "source": "ds" },
    "pattern": { "value": null, "source": null, "note": "URL of published pattern files if any" }
  },
  "radios": [
    {
      "band": "2.4 | 5 | 6",
      "streams": { "value": 2, "source": "ds", "note": "spatial streams, e.g. 2x2:2" },
      "maxWidthMHz": { "value": 40, "source": "ds" },
      "maxTxDbm": { "value": 21, "source": "ds", "note": "basis: per chain conducted | aggregate conducted | EIRP; regulatory domain" },
      "antennaGainDbi": { "value": 4.7, "source": "fcc-ant", "note": "peak gain for this band" },
      "averageGainDbi": { "value": null, "source": null, "note": "peak of the combined average pattern, if published; recorded, not used by the prediction" }
    }
  ],
  "sixGhz": {
    "lowPowerIndoor": { "value": true, "source": "ds" },
    "standardPowerAfc": { "value": false, "source": "ds" }
  },
  "ethernet": [{ "value": "1 x 5GbE (PoE in)", "source": "ds" }],
  "power": {
    "maxDrawW": { "value": 25.5, "source": "ds", "note": "worst case, all radios and features" },
    "poeIn": { "value": "802.3bt class 5", "source": "ds" },
    "reducedModeOn": { "value": "802.3at: 2.4 GHz to 2x2, USB off", "source": "ds", "note": "what is limited on lower PoE, if published" }
  },
  "bom": {
    "mountKit": { "value": "SKU of the included or required mount", "source": "ds" },
    "licence": { "value": "subscription or licence SKU family if required", "source": "ds" }
  },
  "sources": [
    { "id": "ds", "title": "Datasheet title", "url": "https://...", "accessed": "YYYY-MM-DD", "checkedBy": "script" },
    { "id": "fcc-ant", "title": "FCC ID ... antenna exhibit", "url": "https://...", "accessed": "YYYY-MM-DD" }
  ],
  "notes": ["anything a designer must know: e.g. 6 GHz needs a licence tier, dual-5 GHz mode, MLO support"]
}
```

## Rules for filling a profile

1. Prefer the vendor's official datasheet; use FCC filings (fcc.report or fccid.io mirrors of fcc.gov) for antenna gain and per-band conducted power when the datasheet does not give them.
2. Say what the number is: conducted per chain, conducted aggregate, or EIRP; which regulatory domain (US unless noted).
3. If two sources disagree, keep the datasheet value and record the other in `note`.
4. Never fill a gap from memory or from another model. `null` plus a note is correct.
5. `accessed` is the date the page was read.
6. `checkedBy` is `script` when `verify-profile.mjs` ran on the fetched page, `eye` when the page was only read.
7. A model offered in the planner needs a peak gain for 2.4, 5 and 6 GHz. Add its file to the list in `explorer/src/ap-models.js`; a test fails until you do.
