import {describe, it, expect} from 'vitest';
import {type NativeElement} from '@collab/contracts';
import {validateGeneratedCompilation} from './generated-validation.js';
import {compileTable, tableSchema, type TableInput} from './generated-table.js';

const fixture = (): TableInput => ({
  objectId: 'quarterly', frameId: null,
  columns: [{id: 'quarter', label: 'Quý'}, {id: 'revenue', label: 'Doanh thu', type: 'number'}],
  rows: [['Q1', 12.5], ['Q2', 0]],
});
const text = (elements: NativeElement[], id: string) => {
  const element = elements.find(e => e.id === id);
  if (element?.type !== 'text') throw new Error('Expected editable text');
  return element;
};

describe('pure native table compiler', () => {
  it('compiles the old quarterly fixture as bound editable cells with deterministic semantic IDs', () => {
    const input = fixture(), before = structuredClone(input);
    const result = compileTable(input);
    expect(result.elements).toHaveLength(12);
    expect(result.cells).toHaveLength(6);
    expect(result.files).toEqual([]);
    expect(() => validateGeneratedCompilation('table','quarterly',input,null,result.elements)).not.toThrow();
    for (const cell of result.cells) {
      const box = result.elements.find(e => e.id === cell.shapeId)!;
      expect(box.type).toBe('rectangle');
      expect(box.customData).toMatchObject({generatedObjectId: 'quarterly', generatedKind: 'table'});
      expect(text(result.elements, cell.textId).customData).toMatchObject({generatedObjectId: 'quarterly', generatedKind: 'table'});
      expect(box.boundElements).toEqual([{id: cell.textId, type: 'text'}]);
      expect(text(result.elements, cell.textId).containerId).toBe(cell.shapeId);
    }
    const numeric = result.cells.find(c => c.row === 0 && c.columnId === 'revenue')!;
    expect(text(result.elements, numeric.textId)).toMatchObject({text: '12.5', originalText: '12.5', textAlign: 'right'});
    expect(compileTable(input)).toEqual(result);
    expect(input).toEqual(before);
    const updated = compileTable({...input, rows: [['Q1', 99], ['Q2', 0], ['Q3', 3]]});
    expect(updated.cells.slice(0, 6)).toEqual(result.cells);
    expect(compileTable({...input, objectId: 'another'}).elements.map(e => e.id)).not.toEqual(result.elements.map(e => e.id));
  });
});

describe('strict table inputs', () => {
  const invalid: [string, unknown][] = [
    ['empty columns', {...fixture(), columns: []}],
    ['unknown option', {...fixture(), execute: 'bad'}],
    ['short row', {...fixture(), rows: [['Q1']]}],
    ['long row', {...fixture(), rows: [['Q1', 1, 2]]}],
    ['boolean cell', {...fixture(), rows: [['Q1', true]]}],
    ['null cell', {...fixture(), rows: [['Q1', null]]}],
    ['nonfinite cell', {...fixture(), rows: [['Q1', Infinity]]}],
    ['wrong typed cell', {...fixture(), rows: [['Q1', '12']]}],
    ['duplicate columns', {...fixture(), columns: [{id: 'a', label: 'A'}, {id: 'a', label: 'B'}]}],
    ['unknown column field', {...fixture(), columns: [{id: 'a', label: 'A', extra: true}]}],
    ['invalid width', {...fixture(), columns: [{id: 'a', label: 'A', width: 0}], rows: []}],
    ['nonfinite width', {...fixture(), maxWidth: NaN}],
    ['bad direction', {...fixture(), direction: 'sideways'}],
    ['bad color', {...fixture(), headerColor: 'url(https://example.com)'}],
    ['unknown highlight column', {...fixture(), highlight: {column: 'missing'}}],
    ['out of range highlight row', {...fixture(), highlight: {rows: [2]}}],
    ['fractional highlight row', {...fixture(), highlight: {rows: [0.5]}}],
    ['sparse cells', {...fixture(), rows: [new Array(2)]}],
    ['sparse rows', {...fixture(), rows: new Array(2)}],
    ['oversized label', {...fixture(), rows: [['x'.repeat(2001), 1]]}],
  ];
  for (const [name, input] of invalid) it(`rejects ${name} with a typed diagnostic`, () => {
    expect(tableSchema.safeParse(input).success).toBe(false);
    expect(() => compileTable(input)).toThrowError(expect.objectContaining({code: 'INVALID_TABLE', diagnostics: expect.arrayContaining([expect.objectContaining({path: expect.any(String)})])}));
  });
  it('allows a header-only table and exact zero values', () => {
    expect(compileTable({...fixture(), rows: []}).elements).toHaveLength(4);
    expect(compileTable(fixture()).elements.some(e => e.type === 'text' && e.text === '0')).toBe(true);
  });
});

describe('content sizing and native wrapping', () => {
  it('wraps whole words and explicit blank lines, with row heights enclosing every bound caption', () => {
    const result = compileTable({objectId: 'wrapped', columns: [{id: 'name', label: 'Name', width: 80}], rows: [['alpha beta\n\ngamma'], ['abcdefghijk']]});
    expect(text(result.elements, result.cells[1].textId).text).toBe('alpha\nbeta\n\ngamma');
    expect(text(result.elements, result.cells[1].textId).originalText).toBe('alpha beta\n\ngamma');
    expect(text(result.elements, result.cells[2].textId).text).toBe('abcde\nfghij\nk');
    for (const cell of result.cells) {
      const box = result.elements.find(e => e.id === cell.shapeId)!;
      const caption = text(result.elements, cell.textId);
      expect(caption.x).toBeGreaterThan(box.x);
      expect(caption.y).toBeGreaterThan(box.y);
      expect(caption.x + caption.width).toBeLessThan(box.x + box.width);
      expect(caption.y + caption.height).toBeLessThan(box.y + box.height);
    }
    expect(result.bounds.height).toBe(264);
  });
  it('content-sizes short columns and allocates a bounded width to long Unicode text without splitting graphemes', () => {
    const result = compileTable({objectId: 'unicode', maxWidth: 180, columns: [{id: 'a', label: 'A'}, {id: 'b', label: 'B'}], rows: [['a', 'Đồng bộ 日本語 👩‍💻 '.repeat(5)]]});
    expect(result.bounds.width).toBeLessThanOrEqual(180);
    const first = result.elements.find(e => e.id === result.cells[0].shapeId)!;
    expect(first.width).toBe(40);
    const value = text(result.elements, result.cells[3].textId);
    expect(value.text).toContain('👩‍💻');
    expect(value.text).not.toMatch(/‍\n|\n‍/);
    expect(value.originalText).toContain('Đồng bộ 日本語');
    expect(result.warnings.every(warning => typeof warning === 'string')).toBe(true);
    validateGeneratedCompilation('table','unicode',{objectId:'unicode'},null,result.elements);
  });
  it('honors explicit table and column widths and fails when a safe box cannot hold the table', () => {
    const result = compileTable({...fixture(), width: 300, columns: [{id: 'quarter', label: 'Quý', width: 80}, {id: 'revenue', label: 'Revenue'}]});
    expect(result.bounds.width).toBe(300);
    expect(result.elements.find(e => e.id === result.cells[1].shapeId)?.width).toBe(220);
    for (const input of [
      {...fixture(), maxWidth: 60},
      {...fixture(), height: 20},
      {...fixture(), width: 200, columns: fixture().columns.map(c => ({...c, width: 150}))},
    ]) expect(() => compileTable(input)).toThrowError(expect.objectContaining({code: 'TABLE_DOES_NOT_FIT'}));
  });
});

describe('RTL, emphasis and safe frame placement', () => {
  it('mirrors logical columns for RTL and auto-detects the first strong letter, while retaining numeric and explicit alignment', () => {
    const input = {objectId: 'rtl', columns: [{id: 'name', label: 'الاسم'}, {id: 'amount', label: 'القيمة', type: 'number' as const}], rows: [['مرحبا', 42]]};
    const rtl = compileTable(input), ltr = compileTable({...input, direction: 'ltr'});
    const box = (result: typeof rtl, index: number) => result.elements.find(e => e.id === result.cells[index].shapeId)!;
    expect(box(rtl, 0).x).toBeGreaterThan(box(rtl, 1).x);
    expect(box(ltr, 0).x).toBeLessThan(box(ltr, 1).x);
    expect(text(rtl.elements, rtl.cells[2].textId).textAlign).toBe('right');
    expect(text(ltr.elements, ltr.cells[2].textId).textAlign).toBe('left');
    expect(text(rtl.elements, rtl.cells[3].textId).textAlign).toBe('right');
    expect(text(rtl.elements, rtl.cells[2].textId).fontFamily).toBe(2);
    expect(text(ltr.elements, ltr.cells[2].textId).fontFamily).toBe(3);
    const explicit = compileTable({...input, direction: 'rtl', columns: [{...input.columns[0], align: 'center'}, input.columns[1]]});
    expect(text(explicit.elements, explicit.cells[2].textId).textAlign).toBe('center');
    expect(rtl.cells).toEqual(ltr.cells);
  });
  it('applies highlights before header/background/zebra, using zero-based data row indices', () => {
    const result = compileTable({...fixture(), rows: [['Q1', 1], ['Q2', 2], ['Q3', 3]], headerColor: '#112233', backgroundColor: '#ffffff', zebra: true, highlight: {rows: [2], column: 'revenue', color: '#ffee00'}});
    const fill = (row: number, col: string) => result.elements.find(e => e.id === result.cells.find(c => c.row === row && c.columnId === col)!.shapeId)!.backgroundColor;
    expect(fill(-1, 'quarter')).toBe('#112233');
    expect(fill(-1, 'revenue')).toBe('#ffee00');
    expect(fill(0, 'quarter')).toBe('#ffffff');
    expect(fill(1, 'quarter')).toBe('#f1f5f9');
    expect(fill(1, 'revenue')).toBe('#ffee00');
    expect(fill(2, 'quarter')).toBe('#ffee00');
  });
  it('uses a frame safe area and validates alongside the pre-existing native frame without emitting that frame', () => {
    const placement = {frameId: 'slide', frame: {x: 100, y: 200, width: 500, height: 300, padding: 20}};
    const result = compileTable({...fixture(), ...placement});
    expect(result.bounds.x).toBe(120);
    expect(result.bounds.y).toBe(220);
    expect(result.bounds.x + result.bounds.width).toBeLessThanOrEqual(580);
    expect(result.bounds.y + result.bounds.height).toBeLessThanOrEqual(480);
    expect(result.elements.every(e => e.frameId === 'slide')).toBe(true);
    expect(result.elements.some(e => e.type === 'frame')).toBe(false);
    const nativeFrame = {...result.elements[0], id: 'slide', type: 'frame', x: 100, y: 200, width: 500, height: 300, frameId: null, boundElements: null, name: 'Slide'};
    delete (nativeFrame as {customData?:unknown}).customData;
    expect(() => validateGeneratedCompilation('table','quarterly',{objectId:'quarterly'},'slide',result.elements,[nativeFrame as NativeElement])).not.toThrow();
    for (const input of [
      {...fixture(), ...placement, x: 110},
      {...fixture(), ...placement, y: 470},
      {...fixture(), ...placement, width: 480},
      {...fixture(), ...placement, frame: {...placement.frame, height: 60}},
    ]) expect(() => compileTable(input)).toThrowError(expect.objectContaining({code: 'TABLE_DOES_NOT_FIT'}));
    const safeBox = compileTable({...fixture(), frameId: 'slide', x: 120, y: 220, width: 400, height: 200});
    expect(safeBox.bounds).toMatchObject({x: 120, y: 220, width: 400});
  });
});

describe('bounded output', () => {
  it('accepts the exact native cell limit and rejects the next row before producing output', () => {
    const columns = [{id: 'a', label: 'A'}, {id: 'b', label: 'B'}, {id: 'c', label: 'C'}, {id: 'd', label: 'D'}];
    const input = {objectId: 'capacity', columns, rows: Array.from({length: 124}, () => ['a', 'b', 'c', 'd'])};
    const result = compileTable(input);
    expect(result.elements).toHaveLength(1000);
    expect(new Set(result.elements.map(e => e.id)).size).toBe(1000);
    expect(new TextEncoder().encode(JSON.stringify(result)).length).toBeLessThanOrEqual(900 * 1024);
    expect(() => compileTable({...input, rows: [...input.rows, ['a', 'b', 'c', 'd']]})).toThrowError(expect.objectContaining({code: 'INVALID_TABLE'}));
    expect(() => compileTable({...input, rows: Array.from({length: 124}, () => ['x'.repeat(100), 'b', 'c', 'd']), maxWidth: 10000})).not.toThrow();
    expect(() => compileTable({...input, rows: Array.from({length: 124}, () => ['x'.repeat(1000), 'b', 'c', 'd'])})).toThrowError(expect.objectContaining({code: 'INVALID_TABLE'}));
  });
});

it('bounds the entire compiler result, including semantic cell IDs, below the command envelope', () => {
  const columns = Array.from({length: 4}, (_, i) => ({id: String(i).repeat(100), label: 'H'}));
  const input = {objectId: 'x'.repeat(100), columns, maxWidth: 10000, rows: Array.from({length: 124}, () => Array.from({length: 4}, () => 'x'.repeat(80)))};
  expect(() => compileTable(input)).toThrowError(expect.objectContaining({code: 'TABLE_LIMIT_EXCEEDED'}));
});

it('normalizes CRLF for display, preserves original source and stable cell IDs after column reorder', () => {
  const input = {objectId: 'identity', columns: [{id: 'a:b', label: 'A'}, {id: 'a', label: 'B'}], rows: [['first\r\nsecond', 123]]};
  const a = compileTable(input);
  const b = compileTable({...input, columns: [...input.columns].reverse(), rows: [[123, 'first\r\nsecond']]});
  expect(new Set(a.elements.map(e => e.id)).size).toBe(8);
  expect(text(a.elements, a.cells[2].textId)).toMatchObject({text: 'first\nsecond', originalText: 'first\r\nsecond'});
  expect(text(a.elements, a.cells[3].textId).textAlign).toBe('right');
  for (const cell of a.cells) expect(b.cells).toContainEqual(cell);
});
