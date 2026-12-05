import {array,enumeration,id,object,str} from '../schema.js';
import type {MatrixData,ThresholdData,FunnelData,CausalLoopData,JSONSchema} from '../types.js';

const nonnegative:JSONSchema={type:'number',minimum:0,maximum:1000000};
export const matrixSchema=object({xAxis:str(40),yAxis:str(40),cells:array(object({id:id(),label:str(36),description:str(60)},['id','label']),4,4)});
export const thresholdSchema=object({title:str(50),max:{type:'number',minimum:0.001,maximum:1000000},limit:nonnegative,bars:array(object({id:id(),label:str(36),value:nonnegative}),10,2)});
export const funnelSchema=object({stages:array(object({id:id(),label:str(36),value:nonnegative}),10,2)});
export const causalLoopSchema=object({variables:array(object({id:id(),label:str(36)}),8,3),links:array(object({id:id(),from:id(),to:id(),polarity:enumeration('+','-')}),16,3)});

export const matrixExample:MatrixData={xAxis:'Effort →',yAxis:'Impact ↑',cells:[{id:'quick-win',label:'Quick win',description:'High impact · low effort'},{id:'major-project',label:'Major project',description:'High impact · high effort'},{id:'fill-in',label:'Fill in',description:'Low impact · low effort'},{id:'avoid',label:'Avoid',description:'Low impact · high effort'}]};
export const thresholdExample:ThresholdData={title:'Requests versus capacity',max:120,limit:80,bars:[{id:'node-a',label:'Node A',value:52},{id:'node-b',label:'Node B',value:104}]};
export const funnelExample:FunnelData={stages:[{id:'visitors',label:'Visitors',value:1000},{id:'trials',label:'Trials',value:320},{id:'paid',label:'Paid',value:72}]};
export const causalLoopExample:CausalLoopData={variables:[{id:'quality',label:'Product quality'},{id:'referrals',label:'Referrals'},{id:'revenue',label:'Revenue'},{id:'investment',label:'Investment'}],links:[{id:'q-r',from:'quality',to:'referrals',polarity:'+'},{id:'r-v',from:'referrals',to:'revenue',polarity:'+'},{id:'v-i',from:'revenue',to:'investment',polarity:'+'},{id:'i-q',from:'investment',to:'quality',polarity:'+'}]};
