import {definitions,makeStream,mix,copy,sum,dot,positive,finite,runEquipment} from './models.js';
export function prepare(config){
  const c=config.components,nodes=config.nodes,edges=config.edges;
  if(!Array.isArray(c)||!c.length||c.length>12||!Array.isArray(nodes)||!nodes.length||nodes.length>100||!Array.isArray(edges)||edges.length>250)throw Error('Invalid flowsheet size');
  c.forEach(x=>{positive(x.mw,'Molecular weight');positive(x.cp,'Heat capacity');positive(x.density,'Density');});
  const by=new Map(nodes.map(n=>[n.id,n]));
  if(by.size!==nodes.length)throw Error('Duplicate equipment IDs');
  if(new Set(edges.map(e=>e.id)).size!==edges.length)throw Error('Duplicate stream IDs');
  const incoming=new Map(nodes.map(n=>[n.id,[]])),outgoing=new Map(nodes.map(n=>[n.id,[]]));
  for(const n of nodes)if(!definitions[n.type]||!n.p)throw Error('Unknown equipment: '+n.name);
  for(const e of edges){
    const a=by.get(e.from),b=by.get(e.to);
    if(!a||!b||a===b||!definitions[a.type].out.includes(e.out)||!definitions[b.type].in.includes(e.in))throw Error('Invalid stream connection '+e.id);
    outgoing.get(a.id).push(e);incoming.get(b.id).push(e);
  }
  for(const n of nodes){
    const d=definitions[n.type];
    for(const p of d.in){const k=incoming.get(n.id).filter(e=>e.in===p).length;if(!k||(!d.multiple&&k!==1))throw Error(n.name+': connect '+p+' inlet'+(d.multiple?'':' to exactly one stream'));}
    for(const p of d.out)if(outgoing.get(n.id).filter(e=>e.out===p).length!==1)throw Error(n.name+': connect '+p+' outlet to exactly one stream');
  }
  const feeds=nodes.filter(n=>n.type==='feed'),sinks=nodes.filter(n=>!definitions[n.type].out.length);
  if(!feeds.length||!sinks.length)throw Error('Add at least one feed and one product or purge');
  function reach(seeds,map,field){const seen=new Set(seeds.map(n=>n.id)),q=[...seen];while(q.length)for(const e of map.get(q.shift()))if(!seen.has(e[field])){seen.add(e[field]);q.push(e[field]);}return seen;}
  if(reach(feeds,outgoing,'to').size!==nodes.length||reach(sinks,incoming,'from').size!==nodes.length)throw Error('Every equipment item must lie on a path from feed to product or purge');
  const tears=edges.filter(e=>by.get(e.from).type==='recycle'),tearIDs=new Set(tears.map(e=>e.id));
  const pending=new Map(nodes.map(n=>[n.id,incoming.get(n.id).filter(e=>!tearIDs.has(e.id)).length]));
  const queue=nodes.filter(n=>pending.get(n.id)===0),order=[];
  while(queue.length){const n=queue.shift();order.push(n);for(const e of outgoing.get(n.id))if(!tearIDs.has(e.id)){pending.set(e.to,pending.get(e.to)-1);if(!pending.get(e.to))queue.push(by.get(e.to));}}
  if(order.length!==nodes.length)throw Error('Unbroken cycle: insert Recycle equipment on each feedback loop');
  return {c,by,incoming,outgoing,tears,tearIDs,order,feeds,sinks};
}
export function simulate(config){
  try{
    const {c,by,incoming,outgoing,tears,tearIDs,order,feeds,sinks}=prepare(config);
    const tolerance=finite(config.solver?.tolerance??1e-7,'Convergence tolerance',1e-12,.01),maxIterations=finite(config.solver?.maxIterations??300,'Maximum iterations',1,2000),relax=finite(config.solver?.relax??.7,'Relaxation factor',.01,1);
    let guesses=new Map(tears.map(e=>[e.id,makeStream(c.map(()=>0),25,101.325,c)]));
    let streams=new Map(),equipment=new Map(),history=[],converged=false,iteration=0;
    function pass(){
      streams=new Map(guesses);equipment=new Map();
      for(const n of order){
        const input={};for(const e of incoming.get(n.id)){const s=streams.get(e.id);if(!s)throw Error('Missing stream '+e.id);(input[e.in]??=[]).push(s);}
        let r;try{r=runEquipment(n,input,c);}catch(err){throw Error(n.name+': '+err.message);}
        equipment.set(n.id,r);
        for(const e of outgoing.get(n.id))if(!tearIDs.has(e.id))streams.set(e.id,r.outputs[e.out]);
      }
    }
    for(iteration=1;iteration<=maxIterations;iteration++){
      pass();let err=0;const next=new Map();
      for(const e of tears){
        const old=guesses.get(e.id),n=equipment.get(e.from).outputs[e.out];
        for(let i=0;i<c.length;i++)err=Math.max(err,Math.abs(n.m[i]-old.m[i])/Math.max(1,n.mass,old.mass));
        if(n.mass>1e-7)err=Math.max(err,Math.abs(n.H-old.H)/Math.max(1,Math.abs(n.H),Math.abs(old.H)),Math.abs(n.P-old.P)/Math.max(1,n.P,old.P));
        const m=old.m.map((v,i)=>(1-relax)*v+relax*n.m[i]),cap=dot(m,c.map(x=>x.cp));
        const T=cap?25+3600*((1-relax)*old.H+relax*n.H)/cap:n.T;
        next.set(e.id,makeStream(m,T,n.P,c));
      }
      history.push(err);
      if(err<=tolerance){converged=true;break;}
      guesses=next;
    }
    if(!converged)return {ok:false,error:'Recycle did not converge within '+maxIterations+' iterations',history,iterations:maxIterations};
    const feedStreams=feeds.map(n=>equipment.get(n.id).outputs.out),sinkStreams=sinks.map(n=>({node:n,s:streams.get(incoming.get(n.id)[0].id)}));
    const generation=c.map((_,i)=>sum([...equipment.values()].map(r=>r.generation[i])));
    const massIn=sum(feedStreams.map(s=>s.mass)),massOut=sum(sinkStreams.map(x=>x.s.mass));
    const residuals={mass:massOut-massIn,components:c.map((_,i)=>sum(sinkStreams.map(x=>x.s.m[i]))-sum(feedStreams.map(s=>s.m[i]))-generation[i]),energy:sum(sinkStreams.map(x=>x.s.H))-sum(feedStreams.map(s=>s.H))+sum([...equipment.values()].map(r=>r.reactionHeat-r.heat))};
    return {ok:true,streams:Object.fromEntries(streams),equipment:Object.fromEntries(equipment),history,iterations:iteration,residuals,feedStreams,sinkStreams};
  }catch(e){return {ok:false,error:e.message,history:[]};}
}
