import type {NativeElement} from '@collab/contracts';
import type {Bounds} from './types.js';
export type {ChartInput} from './generated-chart.schema.js';
export type ChartForm='column'|'bar'|'line'|'area'|'pie'|'donut'|'scatter'|'waterfall'|'funnel';
export type ChartMode='grouped'|'stacked'|'percent';
export type ChartFrame=Extract<NativeElement,{type:'frame'|'magicframe'}>;
export type CompiledChart={elements:NativeElement[];bounds:Bounds;warnings:string[]};
export class ChartCompilerError extends Error {
  constructor(public code:'INVALID_CHART'|'CHART_LAYOUT_LIMIT'|'CHART_LIMIT',message:string){super(message);this.name='ChartCompilerError';}
}
