import {type NativeElement,type JsonValue} from '@collab/contracts';
import {validateGeneratedCompilation} from './generated-validation.js';
import {semanticId,toNativeElements} from './native.js';
import type {Bounds} from './types.js';
import type {ChartInput} from './generated-chart.schema.js';
import {CHART_LIMITS} from './generated-chart.schema.js';
import {ChartCompilerError} from './generated-chart.types.js';

export type Point=[number,number];
const FONT=14,LINE_HEIGHT=1.4,GLYPH=14,INSET=4;
const templateInput={instanceId:'chart-template',preset:'flowchart',schemaVersion:1,theme:'clean',direction:'TB',data:{nodes:[],edges:[]}} as const;
const templates=toNativeElements({nodes:[{id:'shape',label:'Template',x:0,y:0,width:100,height:50}],edges:[{id:'path',from:'shape',to:'shape',bind:false,points:[[0,0],[1,1]]}]},{...templateInput,data:{nodes:[],edges:[]}});
const rectangle=templates.find(e=>e.type==='rectangle')! as Extract<NativeElement,{type:'rectangle'}>;
const text=templates.find(e=>e.type==='text')! as Extract<NativeElement,{type:'text'}>;
const arrow=templates.find(e=>e.type==='arrow')! as Extract<NativeElement,{type:'arrow'}>;
const {elbowed:_elbowed,...line}=arrow;
const PALETTE=['#228be6','#40c057','#fab005','#be4bdb','#f06595','#15aabf'];

export class ChartNativeBuilder {
  readonly elements:NativeElement[]=[];
  readonly warnings:string[]=[];
  constructor(readonly input:ChartInput,readonly bounds:Bounds){}
  private base(role:string,keys:string[],metadata:Record<string,JsonValue>={}) {
    const id=semanticId(this.input.objectId,`chart-${role}`,JSON.stringify(keys));
    return {id,seed:parseInt(id.slice(-7),16),versionNonce:parseInt(id.slice(-7),16),groupIds:[semanticId(this.input.objectId,'chart-group','root')],frameId:this.input.frameId,boundElements:null,roundness:null,
      customData:{generatedObjectId:this.input.objectId,generatedKind:'chart',chartRole:role,...metadata}};
  }
  color(index:number){const palette=this.input.palette??PALETTE;return palette[index%palette.length];}
  private style(color:string,highlightId?:string){return {strokeColor:color,backgroundColor:color,strokeWidth:this.input.highlight?.includes(highlightId??'')?4:1};}
  rect(keys:string[],box:Bounds,color:string,metadata:Record<string,JsonValue>={},highlightId?:string,role='mark'){
    this.elements.push({...structuredClone(rectangle),...this.base(role,keys,metadata),...box,...this.style(color,highlightId)});
  }
  dot(keys:string[],point:Point,color:string,metadata:Record<string,JsonValue>={},highlightId?:string){
    const radius=4;this.elements.push({...structuredClone(rectangle),type:'ellipse',...this.base('mark',keys,metadata),x:point[0]-radius,y:point[1]-radius,width:radius*2,height:radius*2,...this.style(color,highlightId)});
  }
  path(role:string,keys:string[],points:Point[],color:string,filled=false,metadata:Record<string,JsonValue>={},highlightId?:string){
    const [x,y]=points[0],local=points.map(([px,py]):Point=>[px-x,py-y]);
    this.elements.push({...structuredClone(line),type:'line',...this.base(role,keys,metadata),x,y,
      width:Math.max(...points.map(p=>p[0]))-Math.min(...points.map(p=>p[0])),height:Math.max(...points.map(p=>p[1]))-Math.min(...points.map(p=>p[1])),
      points:local,startBinding:null,endBinding:null,startArrowhead:null,endArrowhead:null,...this.style(color,highlightId),backgroundColor:filled?color:'transparent'});
  }
  label(role:string,keys:string[],value:string,box:Bounds,align:'left'|'center'|'right'='center'){
    if(!value)return;
    if(box.width>this.bounds.width||box.height>this.bounds.height)throw new ChartCompilerError('CHART_LAYOUT_LIMIT','Label allocation exceeds placement');
    box={...box,x:Math.max(this.bounds.x,Math.min(box.x,this.bounds.x+this.bounds.width-box.width)),y:Math.max(this.bounds.y,Math.min(box.y,this.bounds.y+this.bounds.height-box.height))};
    const columns=Math.floor(box.width/GLYPH);
    if(columns<1)throw new ChartCompilerError('CHART_LAYOUT_LIMIT','Insufficient width for chart label');
    const lines:string[]=[];
    for(const paragraph of value.split('\n')){
      const chars=Array.from(paragraph);if(!chars.length)lines.push('');
      for(let i=0;i<chars.length;i+=columns)lines.push(chars.slice(i,i+columns).join(''));
    }
    const height=lines.length*FONT*LINE_HEIGHT;
    if(height>box.height+1e-7)throw new ChartCompilerError('CHART_LAYOUT_LIMIT',`Label does not fit: ${value.slice(0,32)}`);
    this.elements.push({...structuredClone(text),...this.base(role,keys),...box,height,y:box.y+(box.height-height)/2,
      fontSize:FONT,lineHeight:LINE_HEIGHT,text:lines.join('\n'),originalText:value,textAlign:align,verticalAlign:'middle',containerId:null,autoResize:false});
  }
  finish(){
    if(this.elements.length>CHART_LIMITS.elements)throw new ChartCompilerError('CHART_LIMIT','Compiled element limit exceeded');
    if(new TextEncoder().encode(JSON.stringify({source:this.input,elements:this.elements})).length>CHART_LIMITS.bytes)throw new ChartCompilerError('CHART_LIMIT','Compiled chart exceeds command byte budget');
    for(const e of this.elements){
      const points=e.type==='line'?e.points.map(([x,y])=>[e.x+x,e.y+y]):[[e.x,e.y],[e.x+e.width,e.y+e.height]];
      if(points.some(([x,y])=>!Number.isFinite(x)||!Number.isFinite(y)||x<this.bounds.x-INSET||y<this.bounds.y-INSET||x>this.bounds.x+this.bounds.width+INSET||y>this.bounds.y+this.bounds.height+INSET))throw new ChartCompilerError('CHART_LAYOUT_LIMIT','Compiled geometry exceeds bounds');
    }
    // This frame exists only to validate reference shape. The writer must resolve
    // frameId against the authoritative scene and check its safe placement area.
    const context:NativeElement[]=this.input.frameId?[{...structuredClone(rectangle),type:'frame',id:this.input.frameId,name:null,frameId:null,boundElements:null,...this.bounds}]:[];
    try{validateGeneratedCompilation('chart',this.input.objectId,this.input as unknown as Record<string,JsonValue>,this.input.frameId,this.elements,context);}
    catch(error){throw new ChartCompilerError('INVALID_CHART',error instanceof Error?error.message:'Invalid chart output');}
    return {elements:this.elements,bounds:{...this.bounds},warnings:this.warnings};
  }
}

export type NumericScale={ticks:number[];fraction:(value:number)=>number};
/** Normalize before subtraction so finite opposite extremes never overflow. */
export function numericScale(values:number[],percent=false):NumericScale {
  const minimum=Math.min(0,...values),maximum=Math.max(0,...values);
  const magnitude=percent?100:Math.max(Math.abs(minimum),Math.abs(maximum))||1;
  let low=minimum/magnitude,high=maximum/magnitude;
  if(low===high){low=0;high=1;}
  const exponent=Math.floor(Math.log10(magnitude)+Math.log10((high-low)/5));
  const power=10**exponent;
  const fraction=power?((high-low)/5)*(magnitude/power):1;
  const nice=fraction<=1?1:fraction<=2?2:fraction<=5?5:10;
  const rawStep=nice*power;
  const step=percent?.2:(Number.isFinite(rawStep)&&rawStep>0?rawStep/magnitude:(high-low)/5);
  const finiteLimit=Number.MAX_VALUE/magnitude;
  low=Math.max(-finiteLimit,Math.floor(low/step)*step);
  high=Math.min(finiteLimit,Math.ceil(high/step)*step);
  if(percent){low=0;high=1;}
  const ticks:number[]=[];
  const first=Math.ceil(low/step-1e-10);
  for(let i=first;i*step<=high+step*1e-9&&ticks.length<12;i++){
    const v=i*step*magnitude;if(Number.isFinite(v))ticks.push(Object.is(v,-0)?0:v);
  }
  return {ticks,fraction:value=>(value/magnitude-low)/(high-low)};
}

export function formatValue(input:ChartInput,value:number,percent=false):string {
  const decimals=input.format?.decimals;
  let number:string;
  if(percent)number=value.toFixed(decimals??0);
  else if(value!==0&&(Math.abs(value)>=1e12||Math.abs(value)<1e-6))number=value.toExponential(decimals??2);
  else if(decimals!==undefined)number=value.toFixed(decimals);
  else number=Number(value.toPrecision(10)).toString();
  return `${input.format?.prefix??''}${number}${percent?'%':''}${input.format?.suffix??''}`;
}
