// Seed fleet from the OSM station snapshot (T-26). Run with `node scripts/gen-fleet.mjs` or add --check in CI.
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const src = fs.readFileSync('src/data/stationResources.ts', 'utf8');
const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const mod = { exports: {} };
vm.runInNewContext(js, { exports: mod.exports, module: mod, require: () => ({}) });
const snap = mod.exports.STATION_RESOURCE_SNAPSHOT;

const SHORT = { ambulance: 'Ambulance', fire_truck: 'Fire truck', rescue_team: 'Rescue', police_unit: 'Police', water_tanker: 'Water', medical_outreach: 'Outreach' };
const fleet = {};
for (const city of ['karachi', 'islamabad']) {
  const counts = {};
  fleet[city] = (snap[city] ?? []).filter((r) => r.type in SHORT).map((r) => {
    counts[r.type] = (counts[r.type] ?? 0) + 1;
    return {
      id: r.id,
      type: r.type,
      callsign: `${SHORT[r.type] ?? r.type} ${counts[r.type]}`,
      status: 'available',
      position: { lat: r.location.lat, lon: r.location.lng },
      station: r.location.label,
      origin: { source: r.source, sourceId: r.sourceId, confidence: r.sourceConfidence, updatedAt: r.sourceUpdatedAt },
    };
  });
}
const out = JSON.stringify({ generated_from: 'src/data/stationResources.ts', note: 'Positions are real OSM stations. Unit counts per station are one each, a team size assumption.', fleet }, null, 1) + '\n';
const target = 'src/ops/fleet.json';
if (process.argv.includes('--check')) {
  if (!fs.existsSync(target) || fs.readFileSync(target, 'utf8') !== out) { console.error('fleet.json is out of date. Run node scripts/gen-fleet.mjs'); process.exit(1); }
  console.log('fleet.json is up to date');
} else {
  fs.writeFileSync(target, out);
  console.log('wrote', target, Object.entries(fleet).map(([c, l]) => `${c}:${l.length}`).join(' '));
}

// Camera catalog. backend/orchestrator/data/cameras.json is the source, the console reads a copy (T-30).
const camSrc = fs.readFileSync('backend/orchestrator/data/cameras.json', 'utf8');
const camDst = 'src/ops/cameras.json';
if (process.argv.includes('--check')) {
  if (!fs.existsSync(camDst) || fs.readFileSync(camDst, 'utf8') !== camSrc) { console.error('cameras.json copy is out of date. Run node scripts/gen-fleet.mjs'); process.exit(1); }
  console.log('cameras.json is up to date');
} else {
  fs.writeFileSync(camDst, camSrc);
  console.log('wrote', camDst);
}
