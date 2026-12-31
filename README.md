![Chure Canopy Watch](assets/banner.svg)

# Chure Canopy Watch
**Mapping forest structure and low-canopy hotspots in Nepal’s Chure Region**

Author: **Charan Bhattarai** ([@chara1243](https://github.com/chara1243))

🌐 **[Open the website](https://chara1243.github.io/chure-canopy-watch/)**

## What it does
- Classifies 2020 canopy height at 10 m
- Screens potential low-canopy areas in former forest
- Ranks them using forest loss, fire, slope and NDVI trend
- Summarises results by district and physiographic region

## Run the analysis
1. Open the [Earth Engine Code Editor](https://code.earthengine.google.com/).
2. Paste `gee/chure_canopy_analysis_v2.js`.
3. Replace the asset paths with assets you can access.
4. Click **Run**, then start exports in the **Tasks** tab.

## Limitations
Hotspots are screening results, not confirmed degradation. ETH canopy height was trained on GEDI, so the GEDI comparison is not independent validation.

## Citation
Charan Bhattarai (2026). *Chure Canopy Watch*. GitHub.
