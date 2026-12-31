/***************************************************************
 OBJECTIVE 2 (v2)
 Forest canopy structure, change and low-canopy hotspots
 Chure Region, Nepal

 NOTE: delete the "Imports" block at the top of the Code Editor
 (assets are declared below).
***************************************************************/

// ============ 1. SETTINGS ====================================
var TREE_H = 5;            // m, tree canopy
var LOW_MIN = 2, LOW_MAX = 10;  // m, low-canopy range
var MAX_SD = 5;            // m, max ETH uncertainty for hotspots
var FOREST_2000 = 30;      // % Hansen tree cover = baseline forest
var STATS_SCALE = 30;      // district tables (use 10 for final run)
var PHYSIO_SCALE = 100;    // whole-Nepal physiographic comparison
var PREVIEW_SCALE = 250;   // on-screen charts only
var FOLDER = 'Chure_Canopy_Height_Analysis';

// ============ 2. ASSETS ======================================
var chure = ee.FeatureCollection('projects/graphite-bliss-486713-v5/assets/Chure_Region');
var nepal = ee.FeatureCollection('projects/graphite-bliss-486713-v5/assets/Nepaldistrict');
var physio = ee.FeatureCollection('projects/graphite-bliss-486713-v5/assets/physiography_nepal_updated');

var studyArea = chure.geometry().dissolve(100);
var country = physio.geometry().bounds();

// Find the district-name column automatically.
var props = nepal.first().propertyNames().getInfo();
var NAME = ['DISTRICT', 'District', 'DIST_EN', 'DIST_NAME', 'DNAME',
            'district', 'NAME'].filter(function(n) {
              return props.indexOf(n) > -1;
            })[0] || 'system:index';
print('District columns:', props, 'Using: ' + NAME);
print('Physiography columns:', physio.first().propertyNames());

var districts = nepal.filterBounds(studyArea).map(function(f) {
  var g = f.geometry().intersection(studyArea, ee.ErrorMargin(100));
  return ee.Feature(g).copyProperties(f)
    .set('zone_area_km2', g.area(100).divide(1e6));
}).filter(ee.Filter.gt('zone_area_km2', 1));

// ============ 3. DATASETS ====================================
// Canopy height 2020 (ETH, 10 m) + uncertainty
var h = ee.Image('users/nlang/ETH_GlobalCanopyHeight_2020_10m_v1').rename('h');
h = h.updateMask(h.gte(0).and(h.lte(70)));
var sd = ee.Image('users/nlang/ETH_GlobalCanopyHeightSD_2020_10m_v1').rename('sd');

// Forest baseline and loss (Hansen 2000-2025)
var gfc = ee.Image('UMD/hansen/global_forest_change_2025_v1_13');
var forest2000 = gfc.select('treecover2000').gte(FOREST_2000);
var lossYear = gfc.select('lossyear').unmask(0);
var loss = forest2000.and(lossYear.gt(0));
var lossAfter2020 = forest2000.and(lossYear.gt(20));

// Land cover
var wc = ee.ImageCollection('ESA/WorldCover/v200').first();  // 2021
var dw = ee.ImageCollection('GOOGLE/DYNAMICWORLD/V1')
  .filterBounds(studyArea).filterDate('2020-01-01', '2021-01-01')
  .select('label').mode();

// Terrain
var dem = ee.Image('USGS/SRTMGL1_003').rename('elevation_m');
var slope = ee.Terrain.slope(dem).rename('slope_deg');

// Rainfall: CHIRPS mean annual, 2001-2025
var rain = ee.ImageCollection('UCSB-CHG/CHIRPS/DAILY')
  .filterDate('2001-01-01', '2026-01-01').sum().divide(25).rename('rain_mm');

// Fire: number of years burned, 2001-2025 (MODIS 500 m)
var years = ee.List.sequence(2001, 2025);
var burnYears = ee.ImageCollection.fromImages(years.map(function(y) {
  return ee.ImageCollection('MODIS/061/MCD64A1')
    .filter(ee.Filter.calendarRange(y, y, 'year'))
    .select('BurnDate').max().gt(0).unmask(0);
})).sum().rename('burn_years');

// Long-term post-monsoon NDVI and trend (MODIS 250 m)
var ndviAnnual = ee.ImageCollection.fromImages(years.map(function(y) {
  var start = ee.Date.fromYMD(y, 10, 1);
  var v = ee.ImageCollection('MODIS/061/MOD13Q1')
    .filterDate(start, start.advance(3, 'month'))
    .select('NDVI').median().multiply(0.0001).rename('ndvi');
  return ee.Image.constant(y).float().rename('t').addBands(v)
    .set('system:time_start', start.millis());
}));
var ndviTrend = ndviAnnual.select(['t', 'ndvi'])
  .reduce(ee.Reducer.linearFit()).select('scale').rename('ndvi_trend');

// Current condition: Sentinel-2 dry season 2025/26
var s2 = ee.ImageCollection('COPERNICUS/S2_SR_HARMONIZED')
  .filterBounds(studyArea).filterDate('2025-11-01', '2026-03-01')
  .linkCollection(ee.ImageCollection('GOOGLE/CLOUD_SCORE_PLUS/V1/S2_HARMONIZED'),
                  ['cs_cdf'])
  .map(function(i) { return i.updateMask(i.select('cs_cdf').gte(0.6)); })
  .median();
var ndvi = s2.normalizedDifference(['B8', 'B4']).rename('ndvi_2026');
var ndmi = s2.normalizedDifference(['B8', 'B11']).rename('ndmi_2026');

// GEDI: footprint height (2019-2020) and biomass (1 km)
var gedi = ee.ImageCollection('LARSE/GEDI/GEDI02_A_002_MONTHLY')
  .filterBounds(studyArea).filterDate('2019-04-01', '2021-01-01')
  .map(function(i) {
    return i.updateMask(i.select('quality_flag').eq(1))
            .updateMask(i.select('degrade_flag').eq(0));
  }).select('rh98').mean();
var agb = ee.Image('LARSE/GEDI/GEDI04_B_002').select('MU').rename('agb_Mg_ha');

// People and protected areas
var pop = ee.ImageCollection('WorldPop/GP/100m/pop')
  .filter(ee.Filter.eq('country', 'NPL'))
  .filter(ee.Filter.eq('year', 2020)).mosaic();
var pa = ee.FeatureCollection('WCMC/WDPA/current/polygons')
  .filter(ee.Filter.eq('ISO3', 'NPL'));
var inPA = ee.Image(0).byte().paint(pa, 1);

// ============ 4. ANALYSIS LAYERS =============================
var treeETH = h.gte(TREE_H).unmask(0);

// How many of 4 products call a pixel tree/forest (0-4)
var agreement = treeETH
  .add(wc.eq(10).unmask(0))
  .add(dw.eq(1).unmask(0))
  .add(forest2000.and(lossYear.eq(0).or(lossYear.gt(20))).unmask(0))
  .rename('tree_agreement');

var heightClass = ee.Image(1)
  .add(h.gte(2)).add(h.gte(5)).add(h.gte(10))
  .add(h.gte(20)).add(h.gte(30))
  .updateMask(h.mask()).rename('height_class');

// Hotspot: low canopy INSIDE former forest, not now crop/built.
var hotspot = h.gte(LOW_MIN).and(h.lt(LOW_MAX))
  .and(sd.lte(MAX_SD)).and(forest2000)
  .and(wc.neq(40)).and(wc.neq(50))
  .unmask(0).rename('hotspot');

// Priority score 0-4 (equal weights, screening only)
var score = loss.focalMax(300, 'circle', 'meters').unmask(0)
  .add(burnYears.gt(0))
  .add(slope.gt(25))
  .add(ndviTrend.lt(0))
  .updateMask(hotspot).rename('priority_score');
var priority = score.gte(2).unmask(0).rename('priority');

// ============ 5. ZONAL STATISTICS ============================
var areaList = [
  ee.Image(1).rename('total_km2'),
  forest2000.rename('forest2000_km2'),
  loss.rename('loss_2001_2025_km2'),
  lossAfter2020.rename('loss_2021_2025_km2'),
  treeETH.rename('tree_canopy_km2'),
  agreement.gte(3).rename('tree_3plus_sources_km2'),
  hotspot.rename('hotspot_km2'),
  priority.rename('priority_km2'),
  hotspot.and(inPA).rename('hotspot_in_PA_km2'),
  inPA.rename('PA_km2'),
  hotspot.and(slope.lt(15)).rename('hotspot_slope_lt15_km2'),
  hotspot.and(slope.gte(15).and(slope.lt(30))).rename('hotspot_slope_15_30_km2'),
  hotspot.and(slope.gte(30)).rename('hotspot_slope_ge30_km2'),
  forest2000.and(sd.gt(MAX_SD)).rename('forest_uncertain_km2'),
  burnYears.gt(0).rename('burned_km2'),
  wc.eq(20).rename('shrub_km2'),
  wc.eq(40).rename('crop_km2'),
  wc.eq(50).rename('built_km2')
];
[1, 2, 3, 4, 5, 6].forEach(function(k) {
  areaList.push(heightClass.eq(k).rename('height_class' + k + '_km2'));
});
var areaStack = ee.Image.cat(areaList.map(function(i) { return i.unmask(0); }))
  .multiply(ee.Image.pixelArea().divide(1e6));

var meanStack = ee.Image.cat([
  h.updateMask(forest2000).rename('forest_height_m'),
  sd.updateMask(forest2000).rename('forest_height_sd_m'),
  dem, slope, rain, ndvi, ndmi, ndviTrend, agb,
  gedi.updateMask(forest2000).rename('gedi_rh98_m')
]);

function pct(f, a, b) {
  return ee.Number(f.get(a))
    .divide(ee.Number(f.get(b)).max(0.000001)).multiply(100);
}

function summarise(zones, scale) {
  var t = pop.reduceRegions({
    collection: zones,
    reducer: ee.Reducer.sum().setOutputs(['population_2020']),
    scale: 100, tileScale: 8
  });
  t = areaStack.reduceRegions({
    collection: t, reducer: ee.Reducer.sum(), scale: scale, tileScale: 16
  });
  t = meanStack.reduceRegions({
    collection: t, reducer: ee.Reducer.mean(), scale: scale, tileScale: 16
  });
  return t.map(function(f) {
    return f.setGeometry(null).set({
      tree_canopy_pct: pct(f, 'tree_canopy_km2', 'total_km2'),
      loss_pct_of_forest: pct(f, 'loss_2001_2025_km2', 'forest2000_km2'),
      hotspot_pct_of_forest: pct(f, 'hotspot_km2', 'forest2000_km2'),
      priority_pct_of_hotspot: pct(f, 'priority_km2', 'hotspot_km2'),
      pop_density_km2: ee.Number(f.get('population_2020'))
        .divide(ee.Number(f.get('total_km2')).max(0.000001))
    });
  });
}

var tables = {
  District: summarise(districts, STATS_SCALE),
  Physiography: summarise(physio, PHYSIO_SCALE),
  Chure_Total: summarise(
    ee.FeatureCollection([ee.Feature(studyArea, {zone: 'Chure'})]), STATS_SCALE)
};

Object.keys(tables).forEach(function(k) {
  Export.table.toDrive({
    collection: tables[k], description: 'Chure_' + k + '_Statistics',
    folder: FOLDER, fileFormat: 'CSV'
  });
});

// ============ 6. GEDI COMPARISON =============================
// ETH was trained on GEDI, so this is a consistency check,
// NOT an independent accuracy assessment.
var samples = h.rename('eth').addBands(gedi.rename('gedi'))
  .sample({region: studyArea, scale: 25, numPixels: 100000,
           seed: 42, tileScale: 8})
  .map(function(f) {
    var d = ee.Number(f.get('eth')).subtract(f.get('gedi'));
    return f.set({diff: d, sq: d.pow(2)});
  });
var check = ee.FeatureCollection([ee.Feature(null, {
  n: samples.size(),
  bias_m: samples.aggregate_mean('diff'),
  rmse_m: ee.Number(samples.aggregate_mean('sq')).sqrt(),
  r: samples.reduceColumns(ee.Reducer.pearsonsCorrelation(),
                           ['gedi', 'eth']).get('correlation')
})]);
Export.table.toDrive({
  collection: check, description: 'Chure_ETH_vs_GEDI',
  folder: FOLDER, fileFormat: 'CSV'
});

// ============ 7. CHARTS (quick preview) ======================
var lossGroups = ee.List(ee.Image.pixelArea().divide(1e6)
  .addBands(lossYear).updateMask(loss)
  .reduceRegion({
    reducer: ee.Reducer.sum().group({groupField: 1, groupName: 'y'}),
    geometry: studyArea, scale: 100, maxPixels: 1e10, tileScale: 8
  }).get('groups'));
var lossFC = ee.FeatureCollection(lossGroups.map(function(g) {
  g = ee.Dictionary(g);
  return ee.Feature(null, {
    year: ee.Number(g.get('y')).add(2000).format('%d'),
    km2: g.get('sum')
  });
}));
print(ui.Chart.feature.byFeature(lossFC, 'year', ['km2'])
  .setChartType('ColumnChart')
  .setOptions({title: 'Chure annual tree-cover loss (km², preview)',
               colors: ['#d7301f'], legend: {position: 'none'}}));

print(ui.Chart.image.series(ndviAnnual.select('ndvi'), studyArea,
                            ee.Reducer.mean(), 500)
  .setOptions({title: 'Chure post-monsoon NDVI, 2001–2025',
               trendlines: {0: {}}, legend: {position: 'none'}}));

var preview = hotspot.multiply(ee.Image.pixelArea().divide(1e6))
  .reduceRegions({
    collection: districts,
    reducer: ee.Reducer.sum().setOutputs(['hotspot_km2']),
    scale: PREVIEW_SCALE, tileScale: 8
  });
print(ui.Chart.feature.byFeature(preview.sort('hotspot_km2', false),
                                 NAME, ['hotspot_km2'])
  .setChartType('ColumnChart')
  .setOptions({title: 'Low-canopy hotspot area by district (preview)',
               hAxis: {slantedText: true}, legend: {position: 'none'}}));

// ============ 8. MAP =========================================
Map.centerObject(chure, 8);
var greens = ['f7fcf5', 'c7e9c0', '74c476', '238b45', '00441b'];
function add(img, vis, name, shown) {
  Map.addLayer(img.clip(studyArea), vis, name, shown || false);
}
add(h, {min: 0, max: 35, palette: greens}, 'Canopy height (m)', true);
add(sd, {min: 0, max: 10, palette: ['006837', 'ffffcc', 'e31a1c']}, 'Uncertainty');
add(heightClass, {min: 1, max: 6, palette: ['fff7bc', 'd9f0a3', 'addd8e',
    '78c679', '31a354', '006837']}, 'Height classes');
add(agreement, {min: 0, max: 4, palette: ['eeeeee', 'fee08b', 'a6d96a',
    '1a9850', '00441b']}, 'Tree agreement (0-4)');
add(lossYear.selfMask(), {min: 1, max: 25,
    palette: ['ffffb2', 'fd8d3c', 'bd0026']}, 'Loss year');
add(burnYears.selfMask(), {min: 1, max: 8,
    palette: ['fdd0a2', '7f2704']}, 'Years burned');
add(ndviTrend, {min: -0.008, max: 0.008,
    palette: ['b2182b', 'f7f7f7', '1a9850']}, 'NDVI trend');
add(hotspot.selfMask(), {palette: ['ff7f00']}, 'Low-canopy hotspots', true);
add(score, {min: 0, max: 4, palette: ['ffffcc', 'fed976', 'fd8d3c',
    'e31a1c', '800026']}, 'Priority score', true);
Map.addLayer(pa.style({color: '0000ff', fillColor: '00000000'}), {},
             'Protected areas', false);
Map.addLayer(chure.style({color: 'ff0000', fillColor: '00000000'}), {},
             'Chure boundary');

// ============ 9. RASTER EXPORTS ==============================
function exportImage(img, name, scale) {
  Export.image.toDrive({
    image: img.clip(studyArea), description: name, folder: FOLDER,
    region: studyArea.bounds(), scale: scale, crs: 'EPSG:32645',
    maxPixels: 1e13
  });
}
exportImage(h.toFloat(), 'Chure_Canopy_Height_10m', 10);
exportImage(hotspot.toByte(), 'Chure_Hotspots_10m', 10);
exportImage(score.toByte().unmask(255), 'Chure_Priority_Score_30m', 30);
exportImage(agreement.toByte(), 'Chure_Tree_Agreement_30m', 30);
exportImage(ndviTrend.toFloat(), 'Chure_NDVI_Trend_250m', 250);

print('Run the exports from the Tasks tab.');
