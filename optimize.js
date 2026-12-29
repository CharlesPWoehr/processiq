import {copy,finite} from './models.js';
import {simulate} from './solver.js';
import {evaluateEconomics} from './economics.js';
export const metricDefs={
  margin:['Annual contribution margin','$/yr','max'],production:['Target production','kg/h','max'],yield:['Target molar yield','mol/mol','max'],purity:['Target mass purity','fraction','max'],
  cost:['Modeled operating cost','$/yr','min'],energy:['Utility duty magnitude','kW','min'],wasteRate:['Waste generation','kg/h','min'],carbon:['Utility-related emissions','kg CO₂e/yr','min'],
  conversion:['Overall reactant conversion','fraction','max'],electric:['Electrical power','kW','min'],heating:['Heating duty','kW','min'],cooling:['Cooling duty','kW','min'],
  maxT:['Maximum reactor temperature','°C','min'],minDeliveryP:['Minimum product delivery pressure','kPa abs','max'],maxP:['Maximum pressure','kPa abs','min'],maxFlow:['Maximum stream flow','kg/h','min'],massIn:['Fresh feed','kg/h','min'],utility:['Utility expense','$/yr','min']
};
export const fields={feed:{flow:['Feed flow','kg/h',1,1e6],T:['Feed temperature','°C',-100,500],P:['Feed pressure','kPa abs',1,1e6]},pump:{P:['Discharge pressure','kPa abs',1,1e6],eff:['Efficiency','fraction',.01,1]},pipe:{diameter:['Diameter','m',.001,10]},heater:{T:['Outlet temperature','°C',-100,500]},reactor:{T:['Reactor temperature','°C',-100,500],volume:['Reactor volume','m³',.001,1e5]},splitter:{fraction:['Main outlet fraction','fraction',0,1]},exchanger:{area:['Area','m²',0,1e6]}};
export function availableVariables(config){return config.nodes.flatMap(n=>Object.entries(fields[n.type]||{}).map(([key,f])=>({id:n.id,key,label:n.name+' · '+f[0],unit:f[1],min:f[2],max:f[3],value:n.p[key]})));}
export function setVariables(config,vars,values){const c=copy(config);vars.forEach((v,i)=>{const n=c.nodes.find(n=>n.id===v.id);if(!n||!fields[n.type]?.[v.key])throw Error('Unsupported adjustable variable');finite(values[i],v.key,fields[n.type][v.key][2],fields[n.type][v.key][3]);n.p[v.key]=values[i];});return c;}
export function assessment(config,constraints=[]){
  const result=simulate(config);if(!result.ok)return {ok:false,error:result.error};
  try{const metrics=evaluateEconomics(config,result);const checks=constraints.map(c=>{const value=metrics[c.metric];if(typeof value!=='number'||!Number.isFinite(c.limit)||!['min','max'].includes(c.op))throw Error('Invalid constraint');return {...c,value,pass:c.op==='min'?value>=c.limit-1e-8:value<=c.limit+1e-8};});return {ok:true,result,metrics,checks,feasible:checks.every(c=>c.pass)};}catch(e){return {ok:false,error:e.message};}
}
export async function optimize(config,{objective='margin',variables,constraints=[],grid=7},progress=()=>{}){
  if(!metricDefs[objective])throw Error('Invalid optimization objective');
  if(!variables.length||variables.length>4)throw Error('Choose 1–4 variables');
  if(new Set(variables.map(v=>v.id+'|'+v.key)).size!==variables.length)throw Error('Duplicate variable');
  variables.forEach(v=>{const spec=availableVariables(config).find(w=>w.id===v.id&&w.key===v.key);if(!spec)throw Error('Unknown variable');finite(v.lower,'Lower bound',spec.min,spec.max);finite(v.upper,'Upper bound',v.lower,spec.max);});
  const sign=metricDefs[objective][2]==='max'?1:-1,base=assessment(config,constraints),seen=new Set();
  let best=null,history=[],count=0,feasible=0,rejected=0;
  const take=async(values)=>{
    const key=values.map(x=>x.toPrecision(12)).join('|');if(seen.has(key))return;seen.add(key);count++;
    let c=setVariables(config,variables,values),a=assessment(c,constraints);
    if(a.ok&&a.feasible&&Number.isFinite(a.metrics[objective])){
      feasible++;const score=sign*a.metrics[objective];if(!best||score>best.score){best={config:c,assessment:a,values:[...values],score};history.push({evaluation:count,value:a.metrics[objective]});}
    }else rejected++;
    if(count%30===0){progress({count,feasible,best:best?.assessment.metrics[objective]});await new Promise(r=>setTimeout(r,0));}
  };
  const initial=variables.map(v=>config.nodes.find(n=>n.id===v.id).p[v.key]);
  if(initial.every((x,i)=>x>=variables[i].lower&&x<=variables[i].upper))await take(initial);
  const levels=Math.min(grid,variables.length===4?5:9);
  async function walk(i,arr){if(i===variables.length){await take(arr);return;}const {lower:l,upper:u}=variables[i];for(let k=0;k<levels;k++)await walk(i+1,[...arr,l+(u-l)*k/(levels-1)]);}
  await walk(0,[]);
  if(best){let step=variables.map(v=>(v.upper-v.lower)/(levels-1));for(let round=0;round<7;round++){const point=[...best.values];for(let i=0;i<variables.length;i++)for(const sg of [-1,1]){const a=[...point];a[i]=Math.max(variables[i].lower,Math.min(variables[i].upper,a[i]+sg*step[i]));await take(a);}step=step.map(x=>x*.5);}}
  progress({count,feasible,best:best?.assessment.metrics[objective]});
  return {base,best,count,feasible,rejected,history,objective,variables,constraints};
}
export async function sweep(config,variable,lower,upper,points,constraints=[],progress=()=>{}){
  finite(points,'Points',2,200);if(!Number.isInteger(points))throw Error('Points must be integer');
  const spec=availableVariables(config).find(v=>v.id===variable.id&&v.key===variable.key);if(!spec)throw Error('Unknown variable');finite(lower,'Lower bound',spec.min,spec.max);finite(upper,'Upper bound',lower,spec.max);
  const rows=[];for(let i=0;i<points;i++){const x=lower+(upper-lower)*i/(points-1);const a=assessment(setVariables(config,[variable],[x]),constraints);rows.push({x,ok:a.ok,feasible:a.ok&&a.feasible,metrics:a.metrics,error:a.error});if(i%10===0){progress(i+1);await new Promise(r=>setTimeout(r,0));}}return rows;
}
