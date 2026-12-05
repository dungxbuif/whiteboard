import {z} from 'zod';

/** Local compiler guards, not measured public MCP capacity limits. */
export const CHART_LIMITS={items:1000,series:64,label:200,annotations:20,elements:1000,bytes:900*1024} as const;
const id=z.string().min(1).max(100).regex(/^[A-Za-z0-9_-]+$/);
const label=z.string().max(CHART_LIMITS.label).refine(s=>!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(s),'Unsafe label');
const finite=z.number().finite();
const color=z.string().regex(/^#[0-9a-fA-F]{6}$/);
const category=z.strictObject({id,label});
const series=z.strictObject({id,label,values:z.array(finite).min(1).max(CHART_LIMITS.items)});
const value=category.extend({value:finite});
const common={
  objectId:id,
  frameId:id.nullable(),
  x:finite,y:finite,
  width:finite.min(320).max(100000),height:finite.min(240).max(100000),
  title:label.optional(),
  palette:z.array(color).min(1).max(CHART_LIMITS.series).optional(),
  highlight:z.array(id).max(CHART_LIMITS.items).optional(),
  legend:z.boolean().optional(),valueLabels:z.boolean().optional(),
  axes:z.strictObject({xLabel:label.optional(),yLabel:label.optional(),showTicks:z.boolean().optional()}).optional(),
  format:z.strictObject({prefix:label.optional(),suffix:label.optional(),decimals:z.number().int().min(0).max(12).optional()}).optional(),
  annotations:z.array(z.strictObject({id,text:label,x:finite.min(0).max(1),y:finite.min(0).max(1)})).max(CHART_LIMITS.annotations).optional(),
};
const cartesian={categories:z.array(category).min(1).max(CHART_LIMITS.items),series:z.array(series).min(1).max(CHART_LIMITS.series)};
const mode=z.enum(['grouped','stacked','percent']).optional();
const variants=z.discriminatedUnion('type',[
  z.strictObject({...common,type:z.literal('column'),...cartesian,mode}),
  z.strictObject({...common,type:z.literal('bar'),...cartesian,mode}),
  z.strictObject({...common,type:z.literal('area'),...cartesian,mode}),
  z.strictObject({...common,type:z.literal('line'),...cartesian,mode:z.literal('grouped').optional()}),
  z.strictObject({...common,type:z.literal('scatter'),series:z.array(z.strictObject({id,label,points:z.array(z.strictObject({id,x:finite,y:finite,label:label.optional()})).min(1).max(CHART_LIMITS.items)})).min(1).max(CHART_LIMITS.series)}),
  z.strictObject({...common,type:z.literal('pie'),values:z.array(value.extend({value:finite.nonnegative()})).min(1).max(CHART_LIMITS.items)}),
  z.strictObject({...common,type:z.literal('donut'),values:z.array(value.extend({value:finite.nonnegative()})).min(1).max(CHART_LIMITS.items)}),
  z.strictObject({...common,type:z.literal('funnel'),values:z.array(value.extend({value:finite.nonnegative()})).min(1).max(CHART_LIMITS.items)}),
  z.strictObject({...common,type:z.literal('waterfall'),values:z.array(value.extend({total:z.boolean().optional()})).min(1).max(CHART_LIMITS.items)}),
]);

export const chartSchema=variants.superRefine((input,ctx)=>{
  const issue=(message:string)=>ctx.addIssue({code:'custom',message});
  const unique=(items:{id:string}[],name:string)=>{if(new Set(items.map(v=>v.id)).size!==items.length)issue(`Duplicate ${name} ID`);};
  unique(input.annotations??[],'annotation');
  if(!Number.isFinite(input.x+input.width)||!Number.isFinite(input.y+input.height)||input.x+input.width===input.x||input.y+input.height===input.y)issue('Unrepresentable bounds');
  if(input.frameId===input.objectId)issue('Frame and generated object IDs must differ');
  if('categories' in input){
    unique(input.categories,'category');unique(input.series,'series');
    if(input.categories.length*input.series.length>CHART_LIMITS.items)issue('Chart item limit exceeded');
    for(const s of input.series)if(s.values.length!==input.categories.length)issue('Series/category length mismatch');
    if(input.mode==='percent'){
      if(input.series.some(s=>s.values.some(v=>v<0)))issue('Percent stacks require nonnegative values');
      for(let c=0;c<input.categories.length;c++)if(!input.series.some(s=>s.values[c]>0))issue('Percent stack has zero denominator');
    }
    if(input.mode==='stacked')for(let c=0;c<input.categories.length;c++){
      let positive=0,negative=0;for(const s of input.series){const v=s.values[c];if(v>0)positive+=v;else negative+=v;}
      if(!Number.isFinite(positive)||!Number.isFinite(negative))issue('Stack overflow');
    }
  }else if(input.type==='scatter'){
    unique(input.series,'series');for(const s of input.series)unique(s.points,'point');
    if(input.series.reduce((n,s)=>n+s.points.length,0)>CHART_LIMITS.items)issue('Chart point limit exceeded');
  }else{
    unique(input.values,'value');
    if(input.type!=='waterfall'&&!input.values.some(v=>v.value>0))issue('At least one positive value required');
    if(input.type==='waterfall'){
      let total=0;for(const v of input.values){total=v.total?v.value:total+v.value;if(!Number.isFinite(total))issue('Waterfall overflow');}
    }
  }
  const known=new Set('series' in input?input.series.map(s=>s.id):input.values.map(v=>v.id));
  if(input.highlight?.some(v=>!known.has(v)))issue('Unknown highlighted ID');
});
export type ChartInput=z.infer<typeof chartSchema>;
