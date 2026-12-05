import {describe,expect,test} from 'vitest';
import {type NativeElement} from '@collab/contracts';
import {validateGeneratedCompilation} from './generated-validation.js';
import {chartSchema,compileChart,ChartCompilerError,type ChartInput,type ChartFrame} from './generated-chart.js';
import {toNativeElements} from './native.js';

const categories=[{id:'a',label:'Alpha'},{id:'b',label:'Beta'}];
const series=[{id:'s1',label:'First',values:[2,4]},{id:'s2',label:'Second',values:[6,4]}];
const box={x:100,y:200,width:800,height:500};
const base={objectId:'chart-1',frameId:null,...box};
const cart=(type:'column'|'bar'|'line'|'area'='column'):ChartInput=>({...base,type,categories,series});
const fixture=(type:ChartInput['type']):ChartInput=>{
  if(type==='column'||type==='bar'||type==='line'||type==='area')return cart(type);
  if(type==='scatter')return {...base,type,series:[{id:'s1',label:'First',points:[{id:'p1',x:-2,y:3},{id:'p2',x:4,y:-1}]}]};
  return {...base,type,values:[{id:'a',label:'Alpha',value:2},{id:'b',label:'Beta',value:6}]};
};
const marks=(out:ReturnType<typeof compileChart>,role='mark')=>out.elements.filter(e=>e.customData?.chartRole===role);
const texts=(out:ReturnType<typeof compileChart>)=>out.elements.filter(e=>e.type==='text').map(e=>e.text);
const mark=(out:ReturnType<typeof compileChart>,category:string,seriesId='s1')=>marks(out).find(e=>e.customData?.categoryId===category&&e.customData?.seriesId===seriesId)!;
function assertContained(elements:NativeElement[],box:{x:number;y:number;width:number;height:number}) {
  for(const e of elements){
    const points=e.type==='line'||e.type==='arrow'?e.points.map(([x,y])=>[e.x+x,e.y+y]):[[e.x,e.y],[e.x+e.width,e.y+e.height]];
    for(const [x,y] of points){expect(x).toBeGreaterThanOrEqual(box.x-1e-7);expect(y).toBeGreaterThanOrEqual(box.y-1e-7);expect(x).toBeLessThanOrEqual(box.x+box.width+1e-7);expect(y).toBeLessThanOrEqual(box.y+box.height+1e-7);}
  }
}

describe('native chart forms',()=>{
  test.each(['column','bar','line','area','pie','donut','scatter','waterfall','funnel'] as const)('%s is strict, editable, bounded and deterministic',type=>{
    const input=fixture(type),before=structuredClone(input),out=compileChart(input);
    expect(out.elements.length).toBeGreaterThan(3);expect(marks(out).length).toBeGreaterThan(0);
    expect(()=>validateGeneratedCompilation('chart',input.objectId,input,null,out.elements)).not.toThrow();
    expect(out.elements.some(e=>e.type==='image')).toBe(false);
    expect(out.elements.every(e=>!e.locked&&!e.isDeleted)).toBe(true);
    expect(Object.keys(out).sort()).toEqual(['bounds','elements','warnings']);expect(out.warnings.every(w=>typeof w==='string')).toBe(true);
    expect(out.elements.every(e=>e.customData?.generatedObjectId===input.objectId&&e.customData?.generatedKind==='chart')).toBe(true);expect(new Set(out.elements.map(e=>e.id)).size).toBe(out.elements.length);
    expect(compileChart(input)).toEqual(out);expect(input).toEqual(before);
    assertContained(out.elements,box);assertContained(out.elements,out.bounds);
  });
  test('bar orientation exchanges value and category dimensions',()=>{
    const column=compileChart(cart()),bar=compileChart(cart('bar'));
    expect(mark(column,'b').height/mark(column,'a').height).toBeCloseTo(2);
    expect(mark(bar,'b').width/mark(bar,'a').width).toBeCloseTo(2);
    expect(mark(column,'a','s2').x).toBeGreaterThan(mark(column,'a').x);
    expect(mark(bar,'a','s2').y).toBeGreaterThan(mark(bar,'a').y);
  });
  test('signed stacks accumulate independently around zero; zero marks have no sliver',()=>{
    const out=compileChart({...cart(),mode:'stacked',series:[{id:'s1',label:'A',values:[2,-3]},{id:'s2',label:'B',values:[6,-1]},{id:'s3',label:'Zero',values:[0,0]}]} as ChartInput);
    const a=mark(out,'a'),b=mark(out,'a','s2'),c=mark(out,'b'),d=mark(out,'b','s2');
    expect(a.x).toBe(b.x);expect(b.y+b.height).toBeCloseTo(a.y);
    expect(c.y+c.height).toBeCloseTo(d.y);expect(a.y+a.height).toBeCloseTo(c.y);
    expect(a.height/b.height).toBeCloseTo(1/3);expect(marks(out).some(e=>e.customData?.seriesId==='s3')).toBe(false);
  });
  test.each(['column','bar','area'] as const)('%s percent stacks normalize each category to 100%%',type=>{
    const out=compileChart({...cart(type),mode:'percent',valueLabels:true} as ChartInput);
    if(type==='column')expect(mark(out,'a').height/(mark(out,'a').height+mark(out,'a','s2').height)).toBeCloseTo(.25);
    if(type==='bar')expect(mark(out,'a').width/(mark(out,'a').width+mark(out,'a','s2').width)).toBeCloseTo(.25);
    expect(texts(out)).toContain('25%');expect(texts(out)).toContain('100%');
  });
  test('line connects actual samples and area closes at its baseline',()=>{
    const line=marks(compileChart(cart('line')))[0],area=marks(compileChart(cart('area')))[0];
    expect(line.type).toBe('line');expect(area.type).toBe('line');
    if(line.type==='line'&&area.type==='line'){expect(line.points).toHaveLength(2);expect(area.points.length).toBeGreaterThan(3);expect(area.points.at(-1)).toEqual(area.points[0]);}
  });
  test('donut slices trace a hole rather than painting a masking disk',()=>{
    const out=compileChart(fixture('donut'));expect(out.elements.filter(e=>e.type==='ellipse')).toHaveLength(0);
    expect(marks(out).every(e=>e.type==='line'&&e.points.length>8)).toBe(true);
    const slice=marks(out)[0];if(slice.type==='line')expect(slice.points.at(-1)).toEqual(slice.points[0]);
  });
  test('scatter scales numeric x and y independently and retains point labels',()=>{
    const out=compileChart({...base,type:'scatter',valueLabels:true,series:[{id:'s1',label:'S',points:[{id:'p1',x:-2,y:3,label:'Left'},{id:'p2',x:4,y:-1,label:'Right'}]}]});
    const [left,right]=marks(out);expect(left.x).toBeLessThan(right.x);expect(left.y).toBeLessThan(right.y);expect(texts(out)).toContain('Left');
  });
  test('waterfall uses running signed deltas and explicit totals reset accumulation',()=>{
    const out=compileChart({...base,type:'waterfall',values:[{id:'a',label:'Start',value:10},{id:'b',label:'Drop',value:-4},{id:'t',label:'Total',value:6,total:true},{id:'c',label:'Gain',value:2}]});
    const m=marks(out);expect(m[0].height/m[1].height).toBeCloseTo(2.5);expect(m[1].y).toBeCloseTo(m[0].y);expect(m[2].y+m[2].height).toBeCloseTo(m[0].y+m[0].height);expect(m[3].y+m[3].height).toBeCloseTo(m[2].y);
  });
  test('funnel conversion uses preceding nonzero stage and marks an undefined rate',()=>{
    const out=compileChart({...base,type:'funnel',values:[{id:'z',label:'Empty',value:0},{id:'a',label:'Start',value:100},{id:'b',label:'Zero',value:0},{id:'c',label:'End',value:25}],valueLabels:true});
    expect(texts(out).some(s=>s.includes('undefined'))).toBe(true);expect(texts(out).some(s=>s.includes('25%'))).toBe(true);
    expect(marks(out).some(e=>e.customData?.categoryId==='z'||e.customData?.categoryId==='b')).toBe(false);
  });
});

describe('input validation and placement',()=>{
  test.each([NaN,Infinity,-Infinity])('rejects nonfinite numeric data %s',value=>{
    for(const type of ['column','bar','line','area'] as const)expect(()=>compileChart({...cart(type),series:[{id:'s',label:'S',values:[value,1]}]})).toThrow(ChartCompilerError);
    for(const type of ['pie','donut','funnel','waterfall'] as const)expect(()=>compileChart({...base,type,values:[{id:'a',label:'A',value}]})).toThrow(ChartCompilerError);
    expect(()=>compileChart({...base,type:'scatter',series:[{id:'s',label:'S',points:[{id:'p',x:value,y:1}]}]})).toThrow(ChartCompilerError);
  });
  test.each(['pie','donut','funnel'] as const)('%s rejects negatives and all-zero input',type=>{
    for(const value of [-1,0])expect(()=>compileChart({...base,type,values:[{id:'a',label:'A',value}]})).toThrow(ChartCompilerError);
  });
  test('zero cartesian, signed line/area and zero scatter remain finite',()=>{
    for(const type of ['column','bar','line','area'] as const){
      const out=compileChart({...cart(type),series:[{id:'s',label:'Zero',values:[0,0]}]});assertContained(out.elements,box);
      expect(()=>compileChart({...cart(type),series:[{id:'s',label:'Signed',values:[-2,3]}]})).not.toThrow();
    }
    expect(()=>compileChart({...base,type:'scatter',series:[{id:'s',label:'S',points:[{id:'p',x:0,y:0}]}]})).not.toThrow();
  });
  test('rejects duplicate IDs, mismatched series, unsafe labels and incompatible modes',()=>{
    const invalid=[{...cart(),categories:[categories[0],categories[0]]},{...cart(),series:[series[0],series[0]]},{...cart(),series:[{...series[0],values:[1]}]},{...cart(),title:'x'.repeat(201)},{...cart('line'),mode:'stacked'},{...fixture('pie'),mode:'stacked'},{...cart(),mode:'percent',series:[{...series[0],values:[0,0]}]},{...cart(),mode:'percent',series:[{...series[0],values:[-1,2]}]},{...cart(),format:{decimals:21}},{...cart(),width:0},{...cart(),palette:[]},{...cart(),annotations:[{id:'a',text:'Oops',x:2,y:0}]}];
    for(const input of invalid)expect(()=>compileChart(input as ChartInput)).toThrow(ChartCompilerError);
  });
  test('handles extreme finite inputs without unsafe sums or overflowing coordinates',()=>{
    for(const values of [[Number.MAX_VALUE,-Number.MAX_VALUE],[1e-300,2e-300]]){
      const out=compileChart({...cart(),series:[{id:'s',label:'S',values}]});assertContained(out.elements,box);
    }
    expect(()=>compileChart({...cart(),mode:'stacked',series:[{id:'s',label:'S',values:[Number.MAX_VALUE,1]},{id:'t',label:'T',values:[Number.MAX_VALUE,1]}]})).toThrow(ChartCompilerError);
  });
  test('stable semantic identities survive ordering, label and value edits; namespaces differ',()=>{
    const original=compileChart(cart());
    const changed=compileChart({...cart(),categories:[{...categories[1],label:'New'},categories[0]],series:[{...series[1],values:[8,6]},{...series[0],values:[5,2]}]});
    expect(mark(original,'a').id).toBe(mark(changed,'a').id);
    expect(mark(original,'a').id).not.toBe(mark(compileChart({...cart(),objectId:'other'}),'a').id);
  });
  test('formatted nice ticks, labels, legends, highlights and annotations stay in bounds',()=>{
    const out=compileChart({...cart(),title:'Revenue',axes:{xLabel:'Month',yLabel:'USD'},valueLabels:true,format:{prefix:'$',suffix:'k',decimals:1},highlight:['s2'],annotations:[{id:'n',text:'Note',x:1,y:0}]});
    const labels=texts(out);expect(labels).toContain('$2.0k');expect(labels).toContain('Month');expect(labels).toContain('USD');expect(labels).toContain('Revenue');expect(labels).toContain('First');expect(labels).toContain('Note');
    expect(marks(out).filter(e=>e.customData?.seriesId==='s2').every(e=>e.strokeWidth>2)).toBe(true);
    assertContained(out.elements,box);
  });
  test('frame placement validates references and includes every label in its safe area',()=>{
    const template=toNativeElements({nodes:[{id:'f',label:'',x:30,y:50,width:1000,height:700}],edges:[]},{instanceId:'frame',preset:'flowchart',schemaVersion:1,theme:'clean',direction:'TB',data:{nodes:[],edges:[]}})[0];
    const frame={...template,type:'frame',id:'frame-1',name:'Slide'} as ChartFrame;
    const out=compileChart({...cart(),frameId:frame.id,x:46,y:66,width:968,height:668});expect(out.elements.every(e=>e.frameId==='frame-1')).toBe(true);expect(out.elements.map(e=>e.id)).not.toContain(frame.id);
    expect(()=>validateGeneratedCompilation('chart','chart-1',cart(),frame.id,out.elements,[frame])).not.toThrow();
    assertContained(out.elements,{x:46,y:66,width:968,height:668});
    expect(out.elements.every(e=>e.customData?.generatedObjectId==='chart-1'&&e.customData?.generatedKind==='chart')).toBe(true);
  });
});

test('exports a strict Zod input boundary with an unknown compiler entry',()=>{expect(chartSchema.safeParse(cart()).success).toBe(true);expect(chartSchema.safeParse({...cart(),unknown:true}).success).toBe(false);expect(()=>compileChart(null)).toThrow(ChartCompilerError);expect(()=>compileChart({...cart(),objectId:undefined})).toThrow(ChartCompilerError);});

describe('chart edge geometry regressions',()=>{
  test.each(['line','area','scatter'] as const)('%s labels remain inside placement without a legend',type=>{
    const out=compileChart({...fixture(type),legend:false});assertContained(out.elements,box);
    expect(out.elements.some(e=>e.customData?.chartRole==='legend')).toBe(false);
  });
  test('zero pie slices stay absent while a full donut retains a real hole',()=>{
    const out=compileChart({...base,type:'donut',values:[{id:'zero',label:'Zero',value:0},{id:'full',label:'Full',value:4}]});
    expect(marks(out)).toHaveLength(1);const path=marks(out)[0];
    expect(path.customData?.categoryId).toBe('full');
    if(path.type==='line'){
      const absolute=path.points.map(([x,y])=>[path.x+x,path.y+y]);
      const xs=absolute.map(v=>v[0]),ys=absolute.map(v=>v[1]);
      const cx=(Math.min(...xs)+Math.max(...xs))/2,cy=(Math.min(...ys)+Math.max(...ys))/2;
      const distances=absolute.map(([x,y])=>Math.hypot(x-cx,y-cy));
      expect(Math.min(...distances)/Math.max(...distances)).toBeCloseTo(.55);
    }else throw new Error('Expected editable polygon');
  });
  test('nice ticks use rounded steps and preserve requested units',()=>{
    const out=compileChart({...cart(),series:[{id:'s',label:'S',values:[3,9]}],format:{suffix:'k'}});
    const tickTexts=out.elements.filter(e=>e.type==='text'&&e.customData?.chartRole==='tick-label').map(e=>e.type==='text'?e.text:'');
    expect(tickTexts).toEqual(['0k','2k','4k','6k','8k','10k']);
  });
  test('funnel extreme conversion rates never stringify Infinity or NaN',()=>{
    const out=compileChart({...base,type:'funnel',legend:false,valueLabels:true,values:[{id:'tiny',label:'Tiny',value:Number.MIN_VALUE},{id:'large',label:'Large',value:Number.MAX_VALUE}]});
    expect(texts(out).join(' ')).not.toMatch(/Infinity|NaN/);
    expect(texts(out).join(' ')).toMatch(/e\+633%/);
  });
  test('schema rejects wrong form fields, duplicate point IDs and non-JSON accessors',()=>{
    for(const input of [
      {...fixture('pie'),categories},
      {...fixture('scatter'),series:[{id:'s',label:'S',points:[{id:'p',x:0,y:1},{id:'p',x:2,y:3}]}]},
      {...cart(),annotations:[{id:'a',text:'A',x:0,y:0},{id:'a',text:'B',x:1,y:1}]},
      {...cart(),get title(){throw new Error('Getter must never execute');}},
    ])expect(()=>compileChart(input)).toThrow(ChartCompilerError);
  });
  test('multilingual labels retain original editable text when wrapped',()=>{
    const label='Doanh thu Việt Nam 日本語';
    const out=compileChart({...cart(),categories:[{id:'a',label},categories[1]]});
    expect(out.elements.some(e=>e.type==='text'&&e.originalText===label)).toBe(true);assertContained(out.elements,box);
  });
});
