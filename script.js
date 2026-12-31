const $ = id => document.getElementById(id);
const metrics = {
  forest_height_m: 'Mean height in former forest (m)',
  tree_canopy_pct: 'Tree canopy (%)',
  forest2000_km2: 'Forest in 2000 (km²)',
  loss_pct_of_forest: 'Forest loss 2001–2025 (%)',
  burned_km2: 'Burned area (km²)',
  ndvi_2026: 'NDVI, dry season 2025/26',
  agb_Mg_ha: 'Biomass (Mg/ha)',
  pop_density_km2: 'Population density (per km²)'
};
const xvars = {elevation_m: 'Elevation (m)', slope_deg: 'Slope (°)', rain_mm: 'Rainfall (mm)', pop_density_km2: 'Population density'};
const classNames = ['<2 m', '2–5 m', '5–10 m', '10–20 m', '20–30 m', '≥30 m'];
const colors = ['#e6c229', '#b5d33d', '#6cc04a', '#2a9d5c', '#1b7f8e', '#264b96'];
const charts = {};
Chart.defaults.font.size = 16;

function draw(id, type, data, options = {}) {
  if (charts[id]) charts[id].destroy();
  charts[id] = new Chart($(id), {type, data, options: {maintainAspectRatio: false, ...options}});
}
const title = text => ({plugins: {title: {display: true, text}}});
const fill = (id, obj) => Object.entries(obj).forEach(([v, t]) => $(id).add(new Option(t, v)));
const load = file => new Promise((resolve, reject) => Papa.parse('data/' + file, {
  download: true, header: true, dynamicTyping: true, skipEmptyLines: true,
  complete: r => resolve(r.data), error: reject
}));
const classes = r => classNames.map((_, i) => r['height_class' + (i + 1) + '_km2']);

Promise.all([load('districts.csv'), load('physiography.csv'), load('gedi.csv')])
.then(([all, regions, [g]]) => {
  const rows = all.filter(r => r.total_km2 >= 50);
  fill('metric', metrics);
  fill('xvar', xvars);
  rows.map(r => r.DISTRICT).sort().forEach(n => $('district').add(new Option(n, n)));

  function byMetric() {
    const k = $('metric').value, label = metrics[k];
    const sorted = [...rows].sort((a, b) => b[k] - a[k]);
    draw('rank', $('type').value, {labels: sorted.map(r => r.DISTRICT),
      datasets: [{label, data: sorted.map(r => r[k]), backgroundColor: '#2a9d5c', borderColor: '#264b96'}]});

    const v = rows.map(r => r[k]), min = Math.min(...v), step = (Math.max(...v) - min) / 8 || 1;
    const counts = Array(8).fill(0);
    v.forEach(x => counts[Math.min(7, Math.floor((x - min) / step))]++);
    const f = x => Number(x.toPrecision(3));
    draw('hist', 'bar', {labels: counts.map((_, i) => f(min + i * step) + ' to ' + f(min + (i + 1) * step)),
      datasets: [{label: 'Number of districts', data: counts, backgroundColor: '#1b7f8e', barPercentage: 1, categoryPercentage: 1}]},
      title(label));
    scatter();
  }
  function scatter() {
    const y = $('metric').value, x = $('xvar').value;
    draw('scatter', 'scatter', {datasets: [{label: 'Districts', backgroundColor: '#d1495b', pointRadius: 6,
      data: rows.map(r => ({x: r[x], y: r[y], name: r.DISTRICT}))}]}, {
      scales: {x: {title: {display: true, text: xvars[x]}}, y: {title: {display: true, text: metrics[y]}}},
      plugins: {tooltip: {callbacks: {label: c => `${c.raw.name}: ${c.raw.x.toFixed(1)}, ${c.raw.y.toFixed(2)}`}}}});
  }
  function pie() {
    const r = rows.find(d => d.DISTRICT === $('district').value);
    draw('pie', 'pie', {labels: classNames, datasets: [{data: classes(r), backgroundColor: colors}]},
      title(r.DISTRICT + ': area by height class (km²)'));
  }
  $('metric').onchange = byMetric;
  $('type').onchange = byMetric;
  $('xvar').onchange = scatter;
  $('district').onchange = pie;
  byMetric(); pie();

  const names = regions.map(r => r.Physio);
  draw('donut', 'doughnut', {labels: names, datasets: [{data: regions.map(r => r.forest2000_km2), backgroundColor: colors}]},
    title('Forest area in 2000 by region (km²)'));
  draw('stack', 'bar', {labels: names, datasets: classNames.map((label, i) => ({label, backgroundColor: colors[i],
    data: regions.map(r => 100 * classes(r)[i] / classes(r).reduce((a, b) => a + b, 0))}))},
    {...title('Height class share by region (%)'), scales: {x: {stacked: true}, y: {stacked: true, max: 100}}});
  draw('polar', 'polarArea', {labels: names, datasets: [{data: regions.map(r => r.loss_pct_of_forest), backgroundColor: colors.map(c => c + 'bb')}]},
    title('Forest loss 2001–2025 (% of 2000 forest)'));

  $('gedi').textContent = `Samples: ${g.n}. Bias: ${g.bias_m.toFixed(2)} m. RMSE: ${g.rmse_m.toFixed(2)} m. Correlation r: ${g.r.toFixed(2)}.`;
})
.catch(e => { $('gedi').textContent = 'Data could not be loaded: ' + e.message; });
