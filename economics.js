import {sum,finite} from './models.js';
export const defaultEconomics={hours:8000,rawPrices:[1,0,0,.2],productPrices:[0,4.5,0,0],electricity:.12,heating:.045,cooling:.018,waste:.18,electricCO2:.37,heatCO2:.23,coolCO2:.06,capital:0,productIndex:1,reactantIndex:0};
export function evaluateEconomics(config,result){
  if(!result.ok)throw Error(result.error);
  const e=config.economics,c=config.components;
  for(const k of ['hours','electricity','heating','cooling','waste','electricCO2','heatCO2','coolCO2','capital'])finite(e[k],k,0,k==='hours'?8784:Infinity);
  for(const k of ['rawPrices','productPrices']){if(!Array.isArray(e[k])||e[k].length!==c.length)throw Error('Price lists need one value per component');e[k].forEach(v=>finite(v,'Price',0));}
  const a=finite(e.reactantIndex,'Reactant index',0,c.length-1),b=finite(e.productIndex,'Product index',0,c.length-1);if(!Number.isInteger(a)||!Number.isInteger(b))throw Error('Choose one component');
  const feed=result.feedStreams,prod=result.sinkStreams.filter(x=>x.node.type==='product'&&x.node.p.role!=='waste').map(x=>x.s),waste=result.sinkStreams.filter(x=>x.node.type==='purge'||x.node.p.role==='waste').map(x=>x.s);
  const comp=(streams,i)=>sum(streams.map(s=>s.m[i]));
  const total=streams=>sum(streams.map(s=>s.mass));
  const massIn=total(feed),productMass=total(prod),production=comp(prod,b),wasteRate=total(waste),feedA=comp(feed,a),outA=comp(prod,a)+comp(waste,a),netB=production-comp(feed,b);
  const equipment=Object.values(result.equipment),electric=sum(equipment.map(r=>r.power)),heating=sum(equipment.map(r=>Math.max(0,r.heat))),cooling=sum(equipment.map(r=>Math.max(0,-r.heat)));
  const annual=(rate)=>rate*e.hours;
  const revenue=annual(sum(c.map((_,i)=>comp(prod,i)*e.productPrices[i]))),raw=annual(sum(c.map((_,i)=>comp(feed,i)*e.rawPrices[i]))),utility=annual(electric*e.electricity+heating*e.heating+cooling*e.cooling),disposal=annual(wasteRate*e.waste),cost=raw+utility+disposal,margin=revenue-cost;
  const energy=heating+cooling+electric,carbon=annual(electric*e.electricCO2+heating*e.heatCO2+cooling*e.coolCO2);
  const reactors=config.nodes.filter(n=>n.type==='reactor'), allStreams=Object.values(result.streams);
  return {production,purity:productMass?production/productMass:0,yield:feedA?netB/feedA*c[a].mw/c[b].mw:0,conversion:feedA?(feedA-outA)/feedA:0,singlePass:reactors.length?result.equipment[reactors[0].id].metrics.conversion:0,
    massIn,productMass,wasteRate,utilization:massIn?productMass/massIn:0,wasteIntensity:production?wasteRate/production:null,energy,energyIntensity:production?energy/production:null,electric,heating,cooling,carbon,revenue,raw,utility,disposal,cost,margin,capital:e.capital,payback:margin>0&&e.capital>0?e.capital/margin:null,maxT:reactors.length?Math.max(...reactors.map(n=>n.p.T)):0,minDeliveryP:Math.min(...(prod.length?prod.map(s=>s.P):[0])),maxP:Math.max(...allStreams.map(s=>s.P)),maxFlow:Math.max(...allStreams.map(s=>s.mass))};
}
