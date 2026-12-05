import {z} from 'zod';
import {type NativeElement, type JsonValue} from '@collab/contracts';
import {validateGeneratedCompilation} from './generated-validation.js';
import {semanticId} from './native.js';
import type {Bounds, Diagnostic} from './types.js';

export const TABLE_LIMITS = {columns: 24, rows: 200, cells: 500, label: 2000, text: 40000, elements: 1000, bytes: 900 * 1024, extent: 10000} as const;
const MIN_COLUMN_WIDTH = 40;
const identifier = z.string().min(1).max(100).refine(value => value.trim().length > 0, 'Identifier must not be blank');
const extent = z.number().finite().positive().max(TABLE_LIMITS.extent);
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Expected a six-digit hex color');
const columnSchema = z.strictObject({
  id: identifier, label: z.string().max(TABLE_LIMITS.label),
  type: z.enum(['string', 'number']).optional(),
  align: z.enum(['left', 'center', 'right']).optional(),
  width: extent.min(MIN_COLUMN_WIDTH).optional(),
});
/** Local compiler contract. frame bounds are optional when the caller already supplies a safe placement box. */
export const tableSchema = z.strictObject({
  objectId: identifier,
  frameId: identifier.nullable().default(null),
  x: z.number().finite().min(-1000000).max(1000000).optional(),
  y: z.number().finite().min(-1000000).max(1000000).optional(),
  width: extent.optional(), height: extent.optional(), maxWidth: extent.optional(),
  columns: z.array(columnSchema).min(1).max(TABLE_LIMITS.columns),
  rows: z.array(z.array(z.union([z.string().max(TABLE_LIMITS.label), z.number().finite()])).max(TABLE_LIMITS.columns)).max(TABLE_LIMITS.rows),
  direction: z.enum(['auto', 'ltr', 'rtl']).default('auto'),
  headerColor: color.default('#e5dbff'), backgroundColor: color.default('#ffffff'),
  zebra: z.boolean().default(false),
  highlight: z.strictObject({rows: z.array(z.number().int().nonnegative()).max(TABLE_LIMITS.rows).optional(), column: identifier.optional(), color: color.optional()}).optional(),
  frame: z.strictObject({x: z.number().finite().min(-1000000).max(1000000), y: z.number().finite().min(-1000000).max(1000000), width: extent, height: extent, padding: z.number().finite().nonnegative().max(TABLE_LIMITS.extent).default(16)}).optional(),
}).superRefine((input, ctx) => {
  const issue = (path: (string | number)[], message: string) => ctx.addIssue({code: 'custom', path, message});
  const ids = new Set<string>();
  input.columns.forEach((column, index) => {
    if (ids.has(column.id)) issue(['columns', index, 'id'], 'Duplicate column ID');
    ids.add(column.id);
  });
  let length = input.columns.reduce((sum, column) => sum + column.label.length, 0);
  input.rows.forEach((row, r) => {
    if (row.length !== input.columns.length) issue(['rows', r], 'Row must contain exactly one cell per column');
    row.forEach((cell, c) => {
      const type = input.columns[c]?.type;
      if (type && typeof cell !== type) issue(['rows', r, c], `Expected ${type} cell`);
      length += String(cell).length;
    });
  });
  if ((input.rows.length + 1) * input.columns.length > TABLE_LIMITS.cells) issue(['rows'], 'Table cell limit exceeded');
  if (length > TABLE_LIMITS.text) issue(['rows'], 'Table text budget exceeded');
  if (input.highlight?.column && !ids.has(input.highlight.column)) issue(['highlight', 'column'], 'Unknown highlighted column');
  input.highlight?.rows?.forEach((row, i) => {
    if (row >= input.rows.length) issue(['highlight', 'rows', i], 'Highlighted row is outside the table');
  });
  if (input.frame && !input.frameId) issue(['frameId'], 'Frame bounds require a frameId');
  if (input.frameId && input.frameId === input.objectId) issue(['frameId'], 'Frame ID must differ from object ID');
});
export type TableInput = z.input<typeof tableSchema>;
export type TableCell = {row: number; columnId: string; shapeId: string; textId: string};
export type CompiledTable = {
  elements: NativeElement[]; bounds: Bounds; warnings: string[];
  cells: TableCell[]; tableId: string; compilerVersion: 1; files: [];
};
export class TableError extends Error {
  constructor(public code: 'INVALID_TABLE' | 'TABLE_DOES_NOT_FIT' | 'TABLE_LIMIT_EXCEEDED', message: string, public diagnostics: Diagnostic[] = []) {
    super(message); this.name = 'TableError';
  }
}
const FONT_SIZE = 16, LINE_HEIGHT = 1.5, INSET = 12, DEFAULT_MAX_WIDTH = 800;
const EPSILON = 0.000001;
const segmenter = new Intl.Segmenter('en', {granularity: 'grapheme'});
const graphemes = (text: string) => Array.from(segmenter.segment(text), part => part.segment);
// Font 3 is the editor's monospace face. Non-Latin fallback uses a conservative two-cell advance.
const glyphWidth = (glyph: string) => FONT_SIZE * (/^[\x20-\x7e]$/.test(glyph.normalize('NFD').replace(/\p{Mark}/gu, '')) ? 0.6 : 1.2);
const measure = (text: string) => graphemes(text).reduce((width, glyph) => width + glyphWidth(glyph), 0);
const lines = (text: string) => text.replace(/\r\n?/g, '\n').split('\n');

function wrap(text: string, width: number): string {
  return lines(text).flatMap(line => {
    const result: string[] = [];
    let current = '', currentWidth = 0;
    for (const word of line.trim().split(/\s+/u).filter(Boolean)) {
      const wordWidth = measure(word), gap = current ? glyphWidth(' ') : 0;
      if (currentWidth + gap + wordWidth <= width + EPSILON) {
        current += (current ? ' ' : '') + word;
        currentWidth += gap + wordWidth;
        continue;
      }
      if (current) {result.push(current); current = ''; currentWidth = 0;}
      for (const glyph of graphemes(word)) {
        const advance = glyphWidth(glyph);
        if (advance > width + EPSILON) throw new TableError('TABLE_DOES_NOT_FIT', 'Column is too narrow for a fallback glyph');
        if (currentWidth + advance > width + EPSILON) {result.push(current); current = ''; currentWidth = 0;}
        current += glyph;
        currentWidth += advance;
      }
    }
    result.push(current);
    return result;
  }).join('\n');
}

function columnWidths(input: z.output<typeof tableSchema>, rows: string[][], available: number): number[] {
  const minimums = input.columns.map((_, c) => Math.max(MIN_COLUMN_WIDTH, ...rows.map(row => Math.max(0, ...graphemes(row[c]).filter(glyph => !/\s/u.test(glyph)).map(glyphWidth)) + INSET * 2)));
  const natural = input.columns.map((_, c) => Math.max(minimums[c], ...rows.map(row => Math.max(...lines(row[c]).map(measure)) + INSET * 2)));
  const widths = input.columns.map((column, c) => column.width ?? natural[c]);
  const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
  const automatic = input.columns.flatMap((column, c) => column.width === undefined ? [c] : []);
  const fixed = sum(widths.filter((_, c) => input.columns[c].width !== undefined));
  const minAuto = sum(automatic.map(c => minimums[c]));
  if (widths.some((width, c) => width + EPSILON < minimums[c]) || fixed + minAuto > available + EPSILON) throw new TableError('TABLE_DOES_NOT_FIT', 'Column widths exceed the available width');
  const target = input.width ?? Math.min(available, sum(widths));
  if (!automatic.length && Math.abs(sum(widths) - target) > EPSILON) throw new TableError('TABLE_DOES_NOT_FIT', 'Fixed column widths must match explicit width');
  if (automatic.length) {
    const extra = target - fixed - minAuto;
    const desires = automatic.map(c => natural[c] - minimums[c]);
    const totalDesire = sum(desires);
    automatic.forEach((c, i) => {widths[c] = minimums[c] + extra * (totalDesire ? desires[i] / totalDesire : 1 / automatic.length);});
  }
  return widths;
}
const STROKE_COLOR = '#1e293b', ZEBRA_COLOR = '#f1f5f9', HIGHLIGHT_COLOR = '#fff3bf';
function isRTL(rows: string[][]): boolean {
  for (const row of rows) for (const text of row) for (const char of text) {
    if (/\p{Letter}/u.test(char)) return /[\p{Script=Hebrew}\p{Script=Arabic}]/u.test(char);
  }
  return false;
}

function base(id: string, type: 'rectangle' | 'text', bounds: Bounds, backgroundColor: string, frameId: string | null) {
  return {id, type, ...bounds, angle: 0, strokeColor: STROKE_COLOR, backgroundColor,
    fillStyle: 'solid' as const, strokeWidth: 1, strokeStyle: 'solid' as const, roundness: null,
    roughness: 0, opacity: 100, seed: 1, version: 1, versionNonce: 1, index: null,
    isDeleted: false, groupIds: [], frameId, boundElements: null, updated: 0, link: null, locked: false};
}

export function compileTable(source: unknown): CompiledTable {
  const parsed = tableSchema.safeParse(source);
  if (!parsed.success) throw new TableError('INVALID_TABLE', 'Invalid table input', parsed.error.issues.map(issue => ({code: 'INVALID_TABLE', path: issue.path.join('.'), message: issue.message})));
  const input = parsed.data;
  const elements: NativeElement[] = [], cells: TableCell[] = [];
  const frame = input.frame;
  const safe = frame ? {x: frame.x + frame.padding, y: frame.y + frame.padding, width: frame.width - frame.padding * 2, height: frame.height - frame.padding * 2} : undefined;
  const origin = {x: input.x ?? safe?.x ?? 0, y: input.y ?? safe?.y ?? 0};
  if (safe && (origin.x < safe.x || origin.y < safe.y || origin.x >= safe.x + safe.width || origin.y >= safe.y + safe.height)) throw new TableError('TABLE_DOES_NOT_FIT', 'Placement lies outside the frame safe area');
  const rows = [input.columns.map(c => c.label), ...input.rows.map(row => row.map(String))];
  const rtl = input.direction === 'rtl' || (input.direction === 'auto' && isRTL(rows));
  const available = Math.min(safe ? safe.x + safe.width - origin.x : TABLE_LIMITS.extent, input.width ?? TABLE_LIMITS.extent, input.maxWidth ?? (input.width === undefined ? DEFAULT_MAX_WIDTH : TABLE_LIMITS.extent));
  if (input.width !== undefined && input.width > available + EPSILON) throw new TableError('TABLE_DOES_NOT_FIT', 'Explicit width exceeds maxWidth');
  const widths = columnWidths(input, rows, available), width = widths.reduce((a, b) => a + b, 0);
  const wrapped = rows.map(row => row.map((value, c) => wrap(value, widths[c] - INSET * 2)));
  const heights = wrapped.map(row => Math.max(...row.map(value => value.split('\n').length)) * FONT_SIZE * LINE_HEIGHT + INSET * 2);
  const height = heights.reduce((a, b) => a + b, 0);
  if (height > Math.min(input.height ?? TABLE_LIMITS.extent, safe ? safe.y + safe.height - origin.y : TABLE_LIMITS.extent) + EPSILON) throw new TableError('TABLE_DOES_NOT_FIT', 'Wrapped table exceeds the available height');
  let y = origin.y;
  rows.forEach((row, rowIndex) => {
    let x = origin.x + (rtl ? width : 0);
    row.forEach((value, colIndex) => {
      const column = input.columns[colIndex], rowNumber = rowIndex - 1;
      const key = JSON.stringify([rowNumber, column.id]);
      const shapeId = semanticId(input.objectId, 'table-cell', key), textId = semanticId(input.objectId, 'table-text', key);
      if (rtl) x -= widths[colIndex];
      const bounds = {x, y, width: widths[colIndex], height: heights[rowIndex]};
      const caption = wrapped[rowIndex][colIndex], captionHeight = caption.split('\n').length * FONT_SIZE * LINE_HEIGHT;
      const highlighted = input.highlight?.column === column.id || (rowNumber >= 0 && input.highlight?.rows?.includes(rowNumber));
      const fill = highlighted ? input.highlight?.color ?? HIGHLIGHT_COLOR : rowIndex === 0 ? input.headerColor : input.zebra && rowNumber % 2 === 1 ? ZEBRA_COLOR : input.backgroundColor;
      const box = {...base(shapeId, 'rectangle', bounds, fill, input.frameId), customData: {generatedObjectId: input.objectId, generatedKind: 'table'}, type: 'rectangle' as const, boundElements: [{id: textId, type: 'text' as const}]};
      const text = {...base(textId, 'text', {x: bounds.x + INSET, y: bounds.y + (bounds.height - captionHeight) / 2, width: bounds.width - INSET * 2, height: captionHeight}, 'transparent', input.frameId), customData: {generatedObjectId: input.objectId, generatedKind: 'table'},
        type: 'text' as const, text: caption, originalText: value, fontSize: FONT_SIZE, fontFamily: rtl ? 2 : 3,
        textAlign: column.align ?? (column.type === 'number' || typeof input.rows[rowNumber]?.[colIndex] === 'number' ? 'right' : rtl ? 'right' : 'left'),
        verticalAlign: 'middle' as const, containerId: shapeId, autoResize: false, lineHeight: LINE_HEIGHT};
      elements.push(box, text);
      cells.push({row: rowNumber, columnId: column.id, shapeId, textId});
      if (!rtl) x += bounds.width;
    });
    y += heights[rowIndex];
  });
  if (new Set(elements.map(element => element.id)).size !== elements.length || elements.some(element => element.id === input.frameId)) throw new TableError('INVALID_TABLE', 'Generated IDs collide with a frame or another cell');
  const validationElements: NativeElement[] = input.frameId ? [
    {...base(input.frameId, 'rectangle', safe ?? {...origin, width, height}, 'transparent', null), type: 'frame', name: null}, ...elements,
  ] : elements;
  try{validateGeneratedCompilation('table',input.objectId,input as unknown as Record<string,JsonValue>,input.frameId,elements,validationElements.slice(0,validationElements.length-elements.length));}
  catch(error){throw new TableError('INVALID_TABLE',error instanceof Error?error.message:'Invalid table output');}
  const result: CompiledTable = {
    tableId: input.objectId, compilerVersion: 1, elements, cells,
    bounds: {...origin, width, height}, files: [],
    warnings: rows.some(row => row.some(value => /[^\x00-\x7f]/.test(value)))
      ? ['Non-ASCII text uses conservative fallback font metrics; verify the rendered fallback font.'] : [],
  };
  if (elements.length > TABLE_LIMITS.elements || new TextEncoder().encode(JSON.stringify({source:input,elements})).length > TABLE_LIMITS.bytes) {
    throw new TableError('TABLE_LIMIT_EXCEEDED', 'Compiled native table exceeds the output budget');
  }
  return result;
}
