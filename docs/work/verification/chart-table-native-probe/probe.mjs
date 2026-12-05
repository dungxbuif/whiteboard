import {writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {compileMermaid} from '../../../../src/packages/diagram-kit/dist/index.js';
import {validateSceneContent} from '../../../../src/packages/collab-contracts/dist/index.js';
import {RenderWorker} from '../../../../src/mcp/dist/render-worker.js';

const template = await compileMermaid('flowchart LR\nA[Template]');
const rect = template.elements.find(element => element.type === 'rectangle');
const text = template.elements.find(element => element.type === 'text');
if (!rect || !text) throw new Error('Native template missing shape or text');

function cell(id, label, x, y, width, height, backgroundColor) {
  const box = {...structuredClone(rect), id, x, y, width, height, backgroundColor,
    boundElements: [{id: `${id}-text`, type: 'text'}]};
  const caption = {...structuredClone(text), id: `${id}-text`, text: label, originalText: label,
    x: x + 8, y: y + (height - 24) / 2, width: width - 16, height: 24, containerId: id};
  delete box.customData;
  delete caption.customData;
  return [box, caption];
}

const elements = [
  ...cell('chart-q1', 'Q1 24', 40, 140, 90, 120, '#d0ebff'),
  ...cell('chart-q2', 'Q2 32', 150, 100, 90, 160, '#d3f9d8'),
  ...cell('chart-q3', 'Q3 18', 260, 170, 90, 90, '#ffe8cc'),
  ...cell('table-h1', 'Quý', 40, 320, 150, 60, '#e5dbff'),
  ...cell('table-h2', 'Doanh thu', 190, 320, 180, 60, '#e5dbff'),
  ...cell('table-r1c1', 'Q1', 40, 380, 150, 60, '#ffffff'),
  ...cell('table-r1c2', '12,5 triệu', 190, 380, 180, 60, '#ffffff'),
];
const scene = validateSceneContent({elements, appState: {viewBackgroundColor:'#ffffff'}, files:{}});
const worker = new RenderWorker();
const png = await worker.render(scene, 'png', {});
const svg = await worker.render(scene, 'svg', {});
if (png.bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') throw new Error('Invalid PNG');
if (!svg.bytes.toString().includes('Doanh thu')) throw new Error('Table text missing from SVG');
const dir = fileURLToPath(new URL('.', import.meta.url));
await Promise.all([writeFile(dir + 'probe.png', png.bytes), writeFile(dir + 'probe.svg', svg.bytes)]);
process.stdout.write(JSON.stringify({elements: scene.elements.length, elementTypes: scene.elements.map(e => e.type), pngBytes: png.bytes.length, svgBytes: svg.bytes.length}) + '\n');
