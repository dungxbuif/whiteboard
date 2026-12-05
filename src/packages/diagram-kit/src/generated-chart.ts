import {assertSerializable} from '@collab/contracts';
import type {Bounds} from './types.js';
import {chartSchema,type ChartInput} from './generated-chart.schema.js';
import {ChartCompilerError,type CompiledChart} from './generated-chart.types.js';
import {ChartNativeBuilder,numericScale,formatValue,type NumericScale,type Point} from './generated-chart.native.js';
export {chartSchema} from './generated-chart.schema.js';
export * from './generated-chart.types.js';

const PAD=16,HEADER=48,FOOTER=90,AXIS_MARGIN=110,LEGEND_WIDTH=160,GAP=12;
type Cartesian=Extract<ChartInput,{categories:unknown}>;
type Scatter=Extract<ChartInput,{type:'scatter'}>;
type Waterfall=Extract<ChartInput,{type:'waterfall'}>;
type Radial=Extract<ChartInput,{type:'pie'|'donut'|'funnel'}>;
const endX=(b:Bounds)=>b.x+b.width,endY=(b:Bounds)=>b.y+b.height;
const clamp=(v:number,low:number,high:number)=>Math.max(low,Math.min(high,v));

function plotBounds(input:ChartInput):Bounds {
  const left=['pie','donut','funnel'].includes(input.type)?PAD:AXIS_MARGIN;
  const plot={x:input.x+left,y:input.y+HEADER,width:input.width-left-(input.legend===false?PAD:LEGEND_WIDTH),height:input.height-HEADER-FOOTER};
  if(plot.width<64||plot.height<64)throw new ChartCompilerError('CHART_LAYOUT_LIMIT','Insufficient chart plot area');
  return plot;
}
function decorations(builder:ChartNativeBuilder,p:Bounds){
  const i=builder.input,b=builder.bounds;
  builder.label('title',[],i.title??'',{x:b.x+AXIS_MARGIN,y:b.y+4,width:b.width-AXIS_MARGIN-PAD,height:36});
  builder.label('axis-title',['x'],i.axes?.xLabel??'',{x:p.x,y:endY(b)-36,width:p.width,height:30});
  builder.label('axis-title',['y'],i.axes?.yLabel??'',{x:b.x+4,y:b.y+4,width:AXIS_MARGIN-8,height:36});
  if(i.legend!==false){
    const entries='series' in i?i.series:i.values;
    entries.forEach((s,n)=>{
      const y=p.y+n*44;
      if(y+40>endY(p))throw new ChartCompilerError('CHART_LAYOUT_LIMIT','Legend does not fit');
      builder.rect(['swatch',s.id],{x:endX(p)+GAP,y:y+14,width:12,height:12},builder.color(n),{},undefined,'legend-swatch');
      builder.label('legend',[s.id],s.label,{x:endX(p)+30,y,width:LEGEND_WIDTH-40,height:40},'left');
    });
  }
  for(const a of i.annotations??[]){
    const width=Math.min(180,p.width),height=40;
    builder.label('annotation',[a.id],a.text,{x:clamp(p.x+a.x*p.width-width/2,p.x,endX(p)-width),y:clamp(p.y+a.y*p.height-height/2,p.y,endY(p)-height),width,height});
  }
}
function axes(builder:ChartNativeBuilder,p:Bounds,value:NumericScale,horizontal=false,percent=false,xNumeric?:NumericScale){
  const i=builder.input;
  const zero=value.fraction(0);
  const baseline=horizontal?p.x+zero*p.width:endY(p)-zero*p.height;
  builder.path('axis',['value'],horizontal?[[baseline,p.y],[baseline,endY(p)]]:[[p.x,baseline],[endX(p),baseline]],'#495057');
  builder.path('axis',['category'],horizontal?[[p.x,endY(p)],[endX(p),endY(p)]]:[[p.x,p.y],[p.x,endY(p)]],'#495057');
  if(i.axes?.showTicks===false)return;
  for(const tick of value.ticks){
    const t=value.fraction(tick),valueLabel=formatValue(i,tick,percent);
    if(horizontal){
      const x=p.x+t*p.width;
      builder.path('tick',['value',String(tick)],[[x,endY(p)],[x,endY(p)+5]],'#868e96');
      builder.label('tick-label',['value',String(tick)],valueLabel,{x:clamp(x-35,p.x-35,endX(p)-35),y:endY(p)+8,width:70,height:40});
    }else{
      const y=endY(p)-t*p.height;
      builder.path('tick',['value',String(tick)],[[p.x-5,y],[p.x,y]],'#868e96');
      builder.label('tick-label',['value',String(tick)],valueLabel,{x:i.x+4,y:y-20,width:AXIS_MARGIN-14,height:40},'right');
    }
  }
  if(xNumeric)for(const tick of xNumeric.ticks){
    const x=p.x+xNumeric.fraction(tick)*p.width;
    builder.label('tick-label',['x',String(tick)],formatValue(i,tick),{x:x-35,y:endY(p)+8,width:70,height:40});
  }
}
function categoryLabels(builder:ChartNativeBuilder,p:Bounds,categories:{id:string;label:string}[],horizontal=false,points=false){
  const band=(horizontal?p.height:p.width)/categories.length;
  categories.forEach((c,n)=>{
    const position=points?(categories.length===1?.5:n/(categories.length-1)):(n+.5)/categories.length;
    const box=horizontal?{x:builder.input.x+4,y:p.y+n*band,width:AXIS_MARGIN-14,height:band}
      :{x:p.x+position*p.width-Math.min(band,200)/2,y:endY(p)+6,width:Math.min(band,200),height:48};
    builder.label('category-label',[c.id],c.label,box,horizontal?'right':'center');
  });
}
function valueLabel(builder:ChartNativeBuilder,keys:string[],label:string,x:number,y:number,p:Bounds){
  const width=Math.min(96,p.width),height=40;
  builder.label('value-label',keys,label,{x:clamp(x-width/2,p.x,endX(p)-width),y:clamp(y-height/2,p.y,endY(p)-height),width,height});
}
function cartesian(builder:ChartNativeBuilder,input:Cartesian,p:Bounds){
  const mode=input.mode??'grouped',percent=mode==='percent',stacked=mode!=='grouped',horizontal=input.type==='bar';
  const count=input.categories.length;
  const values=input.series.map(s=>s.values.slice());
  if(percent)for(let c=0;c<count;c++){
    const max=Math.max(...values.map(s=>s[c]));
    const sum=values.reduce((n,s)=>n+s[c]/max,0);
    for(const s of values)s[c]=(s[c]/max)/sum*100;
  }
  const positive=Array(count).fill(0) as number[],negative=Array(count).fill(0) as number[];
  const cells=values.map(s=>s.map((value,c)=>{
    const from=stacked?(value>=0?positive[c]:negative[c]):0;
    const to=from+value;
    if(stacked){if(value>=0)positive[c]=to;else negative[c]=to;}
    return {value,from,to};
  }));
  const scale=numericScale(cells.flatMap(s=>s.flatMap(v=>[v.from,v.to])),percent);
  axes(builder,p,scale,horizontal,percent);
  categoryLabels(builder,p,input.categories,horizontal,input.type==='line'||input.type==='area');
  const position=(c:number)=>count===1?.5:c/(count-1);
  input.series.forEach((series,s)=>{
    const color=builder.color(s);
    if(input.type==='line'||input.type==='area'){
      const top=cells[s].map((v,c):Point=>[p.x+position(c)*p.width,endY(p)-scale.fraction(v.to)*p.height]);
      let points=top;
      if(input.type==='area'){
        const bottom=cells[s].map((v,c):Point=>[p.x+position(c)*p.width,endY(p)-scale.fraction(v.from)*p.height]).reverse();
        points=[...top,...bottom,top[0]];
      }else if(top.length===1){
        builder.dot(['point',series.id,input.categories[0].id],top[0],color,{seriesId:series.id,categoryId:input.categories[0].id},series.id);
      }
      if(input.type==='area'||top.length>1)builder.path('mark',[series.id],points,color,input.type==='area',{seriesId:series.id},series.id);
      cells[s].forEach((v,c)=>{if(input.valueLabels)valueLabel(builder,[series.id,input.categories[c].id],formatValue(input,v.value,percent),top[c][0],top[c][1]-16,p);});
      return;
    }
    const band=(horizontal?p.height:p.width)/count,groupWidth=band*.8;
    cells[s].forEach((v,c)=>{
      if(v.value===0)return;
      const breadth=stacked?groupWidth:groupWidth/input.series.length;
      const offset=band*c+band*.1+(stacked?0:s*breadth);
      const a=scale.fraction(v.from),b=scale.fraction(v.to);
      const box=horizontal?{x:p.x+Math.min(a,b)*p.width,y:p.y+offset,width:Math.abs(b-a)*p.width,height:breadth}
        :{x:p.x+offset,y:endY(p)-Math.max(a,b)*p.height,width:breadth,height:Math.abs(b-a)*p.height};
      builder.rect([series.id,input.categories[c].id],box,color,{seriesId:series.id,categoryId:input.categories[c].id},series.id);
      if(input.valueLabels)valueLabel(builder,[series.id,input.categories[c].id],formatValue(input,v.value,percent),box.x+box.width/2,box.y+box.height/2,p);
    });
  });
}
function scatter(builder:ChartNativeBuilder,input:Scatter,p:Bounds){
  const points=input.series.flatMap(s=>s.points),xScale=numericScale(points.map(v=>v.x)),yScale=numericScale(points.map(v=>v.y));
  axes(builder,p,yScale,false,false,xScale);
  input.series.forEach((s,n)=>s.points.forEach(v=>{
    const x=p.x+xScale.fraction(v.x)*p.width,y=endY(p)-yScale.fraction(v.y)*p.height;
    builder.dot([s.id,v.id],[x,y],builder.color(n),{seriesId:s.id,pointId:v.id},s.id);
    if(input.valueLabels)valueLabel(builder,[s.id,v.id],v.label??`(${formatValue(input,v.x)}, ${formatValue(input,v.y)})`,x,y-20,p);
  }));
}
function waterfall(builder:ChartNativeBuilder,input:Waterfall,p:Bounds){
  let total=0;
  const steps=input.values.map(v=>{const from=v.total?0:total;total=v.total?v.value:total+v.value;return {...v,from,to:total};});
  const scale=numericScale(steps.flatMap(v=>[v.from,v.to]));axes(builder,p,scale);categoryLabels(builder,p,input.values);
  const band=p.width/steps.length;
  steps.forEach((v,n)=>{
    const a=endY(p)-scale.fraction(v.from)*p.height,b=endY(p)-scale.fraction(v.to)*p.height;
    if(n>0){const y=endY(p)-scale.fraction(steps[n-1].to)*p.height;builder.path('connector',[steps[n-1].id,v.id],[[p.x+(n-.1)*band,y],[p.x+(n+.1)*band,y]],'#868e96');}
    if(v.to!==v.from)builder.rect([v.id],{x:p.x+(n+.1)*band,y:Math.min(a,b),width:band*.8,height:Math.abs(a-b)},builder.color(n),{categoryId:v.id},v.id);
    if(input.valueLabels)valueLabel(builder,[v.id],formatValue(input,v.value),p.x+(n+.5)*band,b-16,p);
  });
}
function conversionRate(value:number,previous:number):string {
  if(value===0)return '0%';
  const rate=value/previous*100;
  if(Number.isFinite(rate)&&rate>0)return `${Number(rate.toPrecision(5))}%`;
  const logarithm=Math.log10(value)-Math.log10(previous)+2,exponent=Math.floor(logarithm);
  return `${(10**(logarithm-exponent)).toFixed(2)}e${exponent>=0?'+':''}${exponent}%`;
}
function radial(builder:ChartNativeBuilder,input:Radial,p:Bounds){
  const maximum=Math.max(...input.values.map(v=>v.value)),normalized=input.values.map(v=>v.value/maximum);
  if(input.type==='funnel'){
    const band=p.height/input.values.length;
    let previous:number|undefined;
    input.values.forEach((v,n)=>{
      const rate=previous===undefined?'undefined':conversionRate(v.value,previous);
      if(v.value>0){
        const width=normalized[n]*p.width,next=(normalized[n+1]??normalized[n])*.9*p.width;
        const top=p.y+n*band,bottom=top+band*.8,cx=p.x+p.width/2;
        builder.path('mark',[v.id],[[cx-width/2,top],[cx+width/2,top],[cx+next/2,bottom],[cx-next/2,bottom],[cx-width/2,top]],builder.color(n),true,{categoryId:v.id},v.id);
      }
      const label=`${v.label}${input.valueLabels?`\n${formatValue(input,v.value)} · ${rate}`:''}`;
      builder.label('value-label',[v.id],label,{x:p.x,y:p.y+n*band,width:p.width,height:band*.8});
      if(previous===undefined)builder.warnings.push(`Funnel conversion undefined for ${v.id}: no preceding nonzero stage`);
      if(v.value>0)previous=v.value;
    });
    return;
  }
  const sum=normalized.reduce((a,b)=>a+b,0),radius=Math.min(p.width,p.height)/2-8,cx=p.x+p.width/2,cy=p.y+p.height/2;
  let angle=-Math.PI/2;
  input.values.forEach((v,n)=>{
    const sweep=normalized[n]/sum*Math.PI*2;
    if(v.value===0)return;
    const segments=Math.max(2,Math.ceil(sweep/(Math.PI/32))),outer:Point[]=[],inner:Point[]=[];
    for(let k=0;k<=segments;k++){
      const a=angle+sweep*k/segments;
      outer.push([cx+Math.cos(a)*radius,cy+Math.sin(a)*radius]);
      inner.push([cx+Math.cos(a)*radius*.55,cy+Math.sin(a)*radius*.55]);
    }
    const points:Point[]=input.type==='donut'?[...outer,...inner.reverse(),outer[0]]:[[cx,cy],...outer,[cx,cy]];
    builder.path('mark',[v.id],points,builder.color(n),true,{categoryId:v.id},v.id);
    const mid=angle+sweep/2;
    valueLabel(builder,[v.id],`${v.label}${input.valueLabels?`\n${formatValue(input,v.value)}`:''}`,cx+Math.cos(mid)*radius*.72,cy+Math.sin(mid)*radius*.72,p);
    angle+=sweep;
  });
}

/** Pure compilation only: callers own source persistence, frame lookup and writes. */
export function compileChart(value:unknown):CompiledChart {
  try{assertSerializable(value);}catch{throw new ChartCompilerError('INVALID_CHART','Chart input must be finite, serializable JSON');}
  const parsed=chartSchema.safeParse(value);
  if(!parsed.success)throw new ChartCompilerError('INVALID_CHART',parsed.error.issues.map(i=>`${i.path.join('.')}: ${i.message}`).join('; '));
  const input=parsed.data,bounds={x:input.x,y:input.y,width:input.width,height:input.height},p=plotBounds(input),builder=new ChartNativeBuilder(input,bounds);
  decorations(builder,p);
  if('categories' in input)cartesian(builder,input,p);
  else if(input.type==='scatter')scatter(builder,input,p);
  else if(input.type==='waterfall')waterfall(builder,input,p);
  else radial(builder,input,p);
  return builder.finish();
}
