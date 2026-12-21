// Writes a GLB for each sample brief into models/. Run with: npm run models
import { readFileSync, writeFileSync } from 'node:fs';
import { parseFacts } from '../lib/brief.ts';
import { buildModel } from '../lib/model/build.ts';
import { toGlb } from '../lib/model/export.ts';
import { modelSpec, type ModelSpec } from '../lib/model/spec.ts';

// three.js writes GLB through the browser's FileReader, which Node does not have.
globalThis.FileReader ??= class {
  result: ArrayBuffer | null = null;
  onloadend: (() => void) | null = null;
  readAsArrayBuffer(blob: Blob) {
    void blob.arrayBuffer().then((buffer) => {
      this.result = buffer;
      this.onloadend?.();
    });
  }
} as unknown as typeof FileReader;

const models: [string, string, Pick<ModelSpec, 'form' | 'trees'>][] = [
  ['alpha-project-a-v1', 'cedar-heights-v1', { form: 'towers', trees: 'conifer' }],
  ['alpha-project-a-v2', 'cedar-heights-v2', { form: 'towers', trees: 'conifer' }],
  ['alpha-project-a-v3', 'cedar-heights-v3', { form: 'towers', trees: 'conifer' }],
  ['beta-project-b-v1', 'maple-court-v1', { form: 'court', trees: 'broadleaf' }],
  ['beta-project-b-v2', 'maple-court-v2', { form: 'court', trees: 'broadleaf' }],
];
for (const [brief, name, layout] of models) {
  const facts = parseFacts(readFileSync(`samples/${brief}.txt`, 'utf8'));
  const model = buildModel(modelSpec(facts, layout));
  model.name = name;
  const glb = await toGlb(model);
  writeFileSync(`models/${name}.glb`, new Uint8Array(glb));
  console.log(`models/${name}.glb  ${(glb.byteLength / 1e6).toFixed(1)} MB  ${facts.map((f) => f.value).join(', ')}`);
}
