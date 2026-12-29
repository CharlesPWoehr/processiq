// Units: kg/h, kmol/h, deg C, kPa absolute, m, m3, kW, kJ/kg/K.
export const R = 8.314462618, REF = 25;
export const sum = v => v.reduce((a,b)=>a+b,0);
export const dot = (a,b)=>sum(a.map((v,i)=>v*b[i]));
export const finite = (v,label,min=-Infinity,max=Infinity)=>{
  if(typeof v!=='number'||!Number.isFinite(v)||v<min||v>max) throw Error(label+' must be between '+min+' and '+max);
  return v;
};
export const positive = (v,label)=>finite(v,label,1e-12);
export const copy = x=>JSON.parse(JSON.stringify(x));
export const defaultComponents = [
  {name:'A',mw:100,cp:2.5,density:1000},
  {name:'B',mw:100,cp:2.5,density:1000},
  {name:'C',mw:100,cp:2.5,density:1000},
  {name:'I',mw:100,cp:2.5,density:1000}
];
export const definitions = {
  feed:{label:'Feed',in:[],out:['out'],defaults:{flow:1000,T:25,P:300,fractions:[.8,0,0,.2]}},
  product:{label:'Product',in:['in'],out:[],defaults:{role:'product'}},
  mixer:{label:'Mixer',in:['in'],out:['out'],multiple:true,defaults:{}},
  splitter:{label:'Splitter',in:['in'],out:['out','branch'],defaults:{fraction:.8}},
  pump:{label:'Pump',in:['in'],out:['out'],defaults:{P:500,eff:.8}},
  pipe:{label:'Pipe',in:['in'],out:['out'],defaults:{length:100,diameter:.08,roughness:.000045,viscosity:.001,K:3,elevation:0}},
  heater:{label:'Heater / cooler',in:['in'],out:['out'],defaults:{T:75}},
  exchanger:{label:'Heat exchanger',in:['hot','cold'],out:['hot','cold'],defaults:{area:20,U:.4}},
  reactor:{label:'CSTR',in:['in'],out:['out'],defaults:{T:80,volume:2,reactant:0,reactions:[{name:'Desired',nu:[-1,1,0,0],kRef:1,E:45,Tref:75,dH:-35},{name:'Side',nu:[-1,0,1,0],kRef:.12,E:80,Tref:75,dH:-20}]}},
  separator:{label:'Recovery separator',in:['in'],out:['out','reject'],defaults:{recoveries:[.05,.94,.06,.03]}},
  recycle:{label:'Recycle',in:['in'],out:['out'],defaults:{}},
  purge:{label:'Purge',in:['in'],out:[],defaults:{role:'waste'}}
};
export function makeStream(m,T,P,components){
  if(m.length!==components.length||m.some(v=>!Number.isFinite(v)||v< -1e-8)) throw Error('Invalid component flow');
  m=m.map(v=>Math.max(0,v)); finite(T,'Temperature (°C)',-100,500);positive(P,'Absolute pressure (kPa)');
  const mass=sum(m), molar=sum(m.map((v,i)=>v/components[i].mw)), volume=sum(m.map((v,i)=>v/components[i].density)), C=dot(m,components.map(c=>c.cp));
  return {m,T,P,mass,molar,volume,density:mass>0?mass/volume:0,cp:mass>0?C/mass:0,H:C*(T-REF)/3600, fractions:m.map(v=>mass?v/mass:0)};
}
export const scaled=(s,f,c)=>makeStream(s.m.map(v=>v*f),s.T,s.P,c);
export const withTP=(s,T,P,c)=>makeStream(s.m,T,P,c);
export function mix(streams,c){
  const m=c.map((_,i)=>sum(streams.map(s=>s.m[i]))), C=dot(m,c.map(x=>x.cp));
  return makeStream(m,C?REF+3600*sum(streams.map(s=>s.H))/C:REF,Math.min(...streams.filter(s=>s.mass>1e-9).map(s=>s.P),...(!streams.some(s=>s.mass>1e-9)?[101.325]:[])),c);
}
export function frictionFactor(Re,rel){
  if(Re===0)return 0; if(Re<2300)return 64/Re;
  const turbulent=.25/(Math.log10(rel/3.7+5.74/Re**.9)**2);
  if(Re>=4000)return turbulent; const w=(Re-2300)/1700;return (1-w)*64/Re+w*turbulent;
}
export function runEquipment(node,inputs,c){
  const p=node.p, s=inputs.in?.[0], result={outputs:{},heat:0,power:0,reactionHeat:0,metrics:{},generation:c.map(()=>0)};
  const out=(x,name='out')=>result.outputs[name]=x;
  const same=(x=s)=>out(x);
  switch(node.type){
    case 'feed':{
      const m=p.fractions; if(!Array.isArray(m)||m.length!==c.length||m.some(v=>!Number.isFinite(v)||v<0||v>1)||Math.abs(sum(m)-1)>1e-7)throw Error('Feed mass fractions must sum to 1');
      out(makeStream(m.map(x=>x*positive(p.flow,'Feed flow')),p.T,p.P,c));break;
    }
    case 'product':case 'purge':result.metrics={flow:s.mass};break;
    case 'mixer':out(mix(inputs.in,c));break;
    case 'splitter':{const f=finite(p.fraction,'Outlet fraction',0,1);out(scaled(s,f,c));out(scaled(s,1-f,c),'branch');break;}
    case 'recycle':same();break;
    case 'pump':{
      const P=positive(p.P,'Pump discharge pressure'), e=finite(p.eff,'Pump efficiency',1e-6,1), dp=P-s.P;
      if(dp< -1e-8)throw Error('Pump discharge pressure cannot be lower than inlet pressure');
      const hydraulic=s.volume/3600*dp;
      result.power=hydraulic/e;result.metrics={head:s.density?dp*1000/(s.density*9.80665):0,hydraulic,pressureRise:dp};
      out(withTP(s,s.T,P,c));break;}
    case 'pipe':{
      const d=positive(p.diameter,'Pipe diameter'),L=finite(p.length,'Pipe length',0),rough=finite(p.roughness,'Roughness',0,d/2),mu=positive(p.viscosity,'Viscosity'),K=finite(p.K,'Minor loss coefficient',0),z=finite(p.elevation,'Elevation');
      const v=s.volume/3600/(Math.PI*d*d/4),Re=s.density*v*d/mu,f=frictionFactor(Re,rough/d),dp=(f*L/d+K)*s.density*v*v/2000+s.density*9.80665*z/1000;
      result.metrics={Re,friction:f,velocity:v,pressureDrop:dp};out(withTP(s,s.T,s.P-dp,c));break;}
    case 'heater':{const o=withTP(s,p.T,s.P,c);out(o);result.heat=o.H-s.H;break;}
    case 'exchanger':{
      const h=inputs.hot[0],l=inputs.cold[0],UA=finite(p.area,'Area',0)*positive(p.U,'U'),Ch=h.mass*h.cp/3600,Cl=l.mass*l.cp/3600;
      const mn=Math.min(Ch,Cl),mx=Math.max(Ch,Cl),cr=mx?mn/mx:0,ntu=mn?UA/mn:0;
      const eps=!mn?0:Math.abs(cr-1)<1e-8?ntu/(1+ntu):(1-Math.exp(-ntu*(1-cr)))/(1-cr*Math.exp(-ntu*(1-cr)));
      const q=eps*mn*(h.T-l.T);
      if(h.mass&&l.mass&&h.T<l.T)throw Error('Heat exchanger hot inlet is colder than cold inlet');
      out(withTP(h,Ch?h.T-q/Ch:h.T,h.P,c),'hot');out(withTP(l,Cl?l.T+q/Cl:l.T,l.P,c),'cold');
      result.metrics={duty:q,effectiveness:eps,NTU:ntu,UA};break;}
    case 'separator':{
      if(!Array.isArray(p.recoveries)||p.recoveries.length!==c.length)throw Error('Specify one recovery for each component');
      p.recoveries.forEach(v=>finite(v,'Recovery',0,1));
      const m=s.m.map((v,i)=>v*p.recoveries[i]);out(makeStream(m,s.T,s.P,c));out(makeStream(s.m.map((v,i)=>v-m[i]),s.T,s.P,c),'reject'); break;}
    case 'reactor':{
      const T=finite(p.T,'Reactor temperature',-100,500),V=positive(p.volume,'Reactor volume'),a=finite(p.reactant,'Reactant index',0,c.length-1);
      if(!Number.isInteger(a)||!Array.isArray(p.reactions)||!p.reactions.length)throw Error('Specify reactant and reactions');
      const n=s.m.map((v,i)=>v/c[i].mw),tau=s.volume?V/s.volume:0;
      const ks=p.reactions.map(r=>{
        if(!Array.isArray(r.nu)||r.nu.length!==c.length||r.nu.some(v=>!Number.isFinite(v))||r.nu[a]!==-1||r.nu.some((v,i)=>i!==a&&v<0))throw Error('Each reaction must consume one mole of the selected reactant and only form products');
        if(Math.abs(dot(r.nu,c.map(x=>x.mw)))>1e-6)throw Error('Reaction '+r.name+' does not conserve mass');
        const k=finite(r.kRef,'Reference rate constant',0)*Math.exp(-finite(r.E,'Activation energy',0)*1000/R*(1/(T+273.15)-1/(finite(r.Tref,'Reference temperature',-100,500)+273.15)));
        if(!Number.isFinite(k))throw Error('Kinetic rate overflow');return k;
      });
      const totalK=sum(ks),nA=n[a]/(1+totalK*tau),ext=ks.map(k=>k*tau*nA);
      let reactionHeat=0;
      p.reactions.forEach((r,j)=>{r.nu.forEach((v,i)=>{n[i]+=v*ext[j];result.generation[i]+=v*ext[j]*c[i].mw;});reactionHeat+=ext[j]*finite(r.dH,'Heat of reaction')/3.6;});
      const o=makeStream(n.map((v,i)=>v*c[i].mw),T,s.P,c);
      out(o);result.reactionHeat=reactionHeat;result.heat=o.H-s.H+reactionHeat;
      result.metrics={tau,conversion:sum(ext)/(sum(ext)+nA||1),yield:ext[0]/(sum(ext)+nA||1),selectivity:sum(ext)?ext[0]/sum(ext):0,extents:ext,rateConstants:ks};break;}
    default:throw Error('Unsupported equipment type '+node.type);
  }
  const ins=Object.values(inputs).flat(),outs=Object.values(result.outputs);
  if(node.type!=='feed'&&!['product','purge'].includes(node.type)){
    result.massResidual=sum(outs.map(x=>x.mass))-sum(ins.map(x=>x.mass));
    result.componentResidual=c.map((_,i)=>sum(outs.map(x=>x.m[i]))-sum(ins.map(x=>x.m[i]))-result.generation[i]);
    result.energyResidual=sum(outs.map(x=>x.H))-sum(ins.map(x=>x.H))+result.reactionHeat-result.heat;
  }else {result.massResidual=0;result.componentResidual=c.map(()=>0);result.energyResidual=0;}
  return result;
}
