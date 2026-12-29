// Browser UI. Engine modules can be imported independently in Node.
const $=id=>document.getElementById(id), esc=v=>String(v??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
const num=(v,d=2)=>v==null||!Number.isFinite(v)?'—':v.toLocaleString('en-US',{maximumFractionDigits:d,minimumFractionDigits:0});
const currency=v=>v==null?'—':(v<0?'−$':'$')+num(Math.abs(v),0);
const compact=v=>v==null?'—':Math.abs(v)>=1e6?num(v/1e6,2)+'M':Math.abs(v)>=1000?num(v/1000,1)+'k':num(v,2);
const pct=v=>v==null?'—':num(v*100,1)+'%';
const metricFormat=(key,v)=>metricDefs[key]?.[1]==='fraction'||metricDefs[key]?.[1]==='mol/mol'?pct(v):metricDefs[key]?.[1]==='$/yr'?currency(v):num(v,2);
let config=manufacturing(),currentExample='manufacturing',view='builder',selected=null,connectedFrom=null,panMode=false,viewBox={x:0,y:55,w:960,h:540},undo=[],latest=null,optResult=null,originalConfig=null,sensitivity=null,busy=false,toastTimer,stale=false;
let objective='margin',variableRows=[],constraints=[],sweepVar='',sweepLo=50,sweepHi=125,sweepPoints=35,sweepMetric='conversion';
const navItems=[['builder','Build'],['results','Simulate'],['optimization','Optimize']];
const opened=new Set();let optError='',sweepError='';
const detail=(key,title,body,caption='')=>'<details class="disclosure" data-detail="'+esc(key)+'" '+(opened.has(key)?'open':'')+'><summary><span>'+esc(title)+'</span>'+(caption?'<small>'+esc(caption)+'</small>':'')+'</summary><div class="detail-body">'+body+'</div></details>';
function keepOpen(){document.querySelectorAll('details[data-detail]').forEach(d=>{if(d.open)opened.add(d.dataset.detail);else opened.delete(d.dataset.detail);});}
const hasReactor=()=>config.nodes.some(n=>n.type==='reactor');
const hasProduct=()=>config.nodes.some(n=>n.type==='product'&&n.p.role!=='waste');
const hasUtility=()=>config.nodes.some(n=>['pump','heater','reactor'].includes(n.type));
const hasWaste=()=>config.nodes.some(n=>n.type==='purge'||n.type==='product'&&n.p.role==='waste');
const hasRevenue=()=>hasProduct()&&config.economics.productPrices.some(v=>v>0);
const processLabel=()=>hasReactor()?'Production rate':'Product throughput';
const primaryMetricKeys=()=>[...(hasProduct()?[hasReactor()?'production':'productMass']:[]),...(hasReactor()&&hasProduct()?['yield']:[]),...(hasUtility()?['energy']:[]),'cost'];
function resetAnalysis(){
  if(currentExample==='manufacturing'){objective='margin';variableRows=[{key:'R|T',lower:50,upper:125},{key:'F|flow',lower:500,upper:1800},{key:'SP|fraction',lower:.2,upper:.9}];constraints=[{metric:'purity',op:'min',limit:.85},{metric:'production',op:'min',limit:350}];sweepVar='R|T';sweepLo=50;sweepHi=125;sweepMetric='conversion';}
  else if(currentExample==='pumping'){objective='cost';variableRows=[{key:'PU|P',lower:200,upper:600},{key:'PI|diameter',lower:.075,upper:.15}];constraints=[{metric:'minDeliveryP',op:'min',limit:200}];sweepVar='PI|diameter';sweepLo=.075;sweepHi=.15;sweepMetric='minDeliveryP';}
  else if(currentExample==='recovery'){objective='energy';variableRows=[{key:'HX|area',lower:0,upper:40}];constraints=[];sweepVar='HX|area';sweepLo=0;sweepHi=40;sweepMetric='energy';}
  else {objective='margin';const v=availableVariables(config)[0];variableRows=v?[{key:v.id+'|'+v.key,lower:Math.max(v.min,v.value*.8),upper:Math.min(v.max,Math.max(v.value*1.2,v.value+1))}]:[];constraints=[];sweepVar=variableRows[0]?.key||'';sweepLo=variableRows[0]?.lower??0;sweepHi=variableRows[0]?.upper??1;}
  optResult=null;originalConfig=null;sensitivity=null;optError='';sweepError='';opened.clear();
}
function toast(msg){$('toast').textContent=msg;$('toast').classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').classList.remove('show'),3200);}
function changed(){stale=true;latest=null;optResult=null;sensitivity=null;optError='';sweepError='';if(view==='builder'){renderCanvas();renderProperties();renderStatus();}}
function remember(){undo.push(copy(config));if(undo.length>40)undo.shift();}
function setConfig(next,reset=true){config=copy(next);selected=null;connectedFrom=null;undo=[];stale=true;latest=null;if(reset)resetAnalysis();if(config.nodes.length)run(false);else render();}
function run(show=true){latest=assessment(config);stale=false;if(show){if(latest.ok)toast('Simulation converged in '+latest.result.iterations+' iteration(s).');else toast(latest.error);}render();}
function statusHTML(){return latest?.ok?'<span class="status good"><i class="dot"></i>'+(view==='results'?'Converged':'Simulation ready')+'</span>':latest&&!latest.ok?'<span class="status bad"><i class="dot"></i>Simulation failed</span>':'<span class="status stale"><i class="dot"></i>Run required</span>';}
function renderStatus(){if($('status'))$('status').innerHTML=statusHTML();if($('build-error'))$('build-error').innerHTML=errorHTML();}
function header(title,subtitle,actions=''){return '<div class="page-head"><div><div class="eyebrow">'+(view==='builder'?'01 / Build':view==='results'?'02 / Simulate':view==='optimization'?'03 / Optimize':'Reference')+'</div><h1>'+esc(title)+'</h1><p>'+esc(subtitle)+'</p></div><div class="actions">'+actions+'<span id="status">'+statusHTML()+'</span></div></div>';}
function errorHTML(){return latest&&!latest.ok?'<div class="alert error"><b>Simulation not solved.</b> '+esc(latest.error)+'</div>':'';}
function btn(label,act,cls=''){return '<button class="btn '+cls+'" data-act="'+act+'">'+label+'</button>';}
function field(label,value,bind,unit='',type='number',extra=''){return '<label class="field"><span>'+esc(label)+(unit?'<em>'+esc(unit)+'</em>':'')+'</span><input type="'+type+'" '+(type==='number'?'step="any"':'')+' value="'+esc(value)+'" data-bind="'+esc(bind)+'" '+extra+'></label>';}
function selectField(label,value,bind,options){return '<label class="field"><span>'+esc(label)+'</span><select data-bind="'+esc(bind)+'">'+options.map(([v,t])=>'<option value="'+esc(v)+'" '+(String(value)===String(v)?'selected':'')+'>'+esc(t)+'</option>').join('')+'</select></label>';}
function table(head,rows){return '<div class="table-wrap"><table><thead><tr>'+head.map(h=>'<th>'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map((x,i)=>'<td'+(i?' class="num"':'')+'>'+x+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';}
function kpi(label,val,sub){return '<div class="panel kpi"><div class="eyebrow">'+esc(label)+'</div><b>'+esc(val)+'</b><small>'+esc(sub)+'</small></div>';}
function render(){keepOpen();$('nav').innerHTML=navItems.map(([v,t],i)=>'<button data-view="'+v+'" class="'+(view===v?'active':'')+'" '+(view===v?'aria-current="page"':'')+'><span class="nav-number">'+(i+1)+'</span>'+t+'</button>').join('');
  $('main').innerHTML='<div class="page '+(view==='builder'?'build-page':'analysis-page')+'">'+({builder:renderBuilder,results:renderResults,optimization:renderOptimization,guide:renderGuide,docs:renderDocs}[view]||renderBuilder)()+'</div>';
  if(view==='builder'){renderCanvas();renderProperties();}
  $('guide-link').classList.toggle('active',view==='guide');$('guide-link').setAttribute('aria-current',view==='guide'?'page':'false');$('guide-link').disabled=busy;
  $('project-menu').querySelectorAll('button').forEach(b=>b.disabled=busy);
}
function goTo(v,solve=false){if(busy)return toast('Please wait for the numerical search to finish.');view=v;if(v==='builder')selected=null;if(solve)run(false);else render();window.scrollTo(0,0);}

const glyph={
  feed:'<path d="M-24 -17H7L25 0 7 17H-24Z"/><path d="M-18 0H16m-8-6 8 6-8 6" fill="none"/>',
  product:'<path d="M-24 -17H6l20 17L6 17h-30Z"/><path d="M-16 0h26m-6-6 6 6-6 6" fill="none"/>',
  purge:'<path d="M-23 -16H9L25 0 9 16h-32Z"/><path d="M-12-5 8 5M-12 5 8-5" fill="none"/>',
  mixer:'<path d="M-24-23 24 0-24 23Z"/><path d="M-22 0H7" fill="none"/>',
  splitter:'<path d="M24-23-24 0 24 23Z"/><path d="M-9 0H22" fill="none"/>',
  pump:'<circle r="23"/><path d="M-13 12V-12L15 0Z"/><path d="M-20 24h40" fill="none"/>',
  pipe:'<rect x="-27" y="-11" width="54" height="22" rx="3"/><path d="M-22 0h44M-14-11v22M14-11v22" fill="none"/>',
  heater:'<circle r="24"/><path d="M-19 10 -9-9 0 9 9-9 19 10" fill="none"/>',
  exchanger:'<circle r="25"/><path d="M-20 10H0V-10H20M-20-10H-6v20H20" fill="none"/>',
  reactor:'<rect x="-22" y="-25" width="44" height="50" rx="9"/><path d="M0-31V10m-13 3 13-7 13 7M-26-13V13M26-13V13" fill="none"/>',
  separator:'<rect x="-19" y="-28" width="38" height="56" rx="16"/><path d="M-16-8H16M-16 3H16M-16 14H16" fill="none"/>',
  recycle:'<circle r="23"/><path d="M-12 1a13 13 0 1 1 4 10M-14 1l-2-12 11 4" fill="none"/>'
};
function icon(type){return '<svg viewBox="-35 -35 70 70" aria-hidden="true"><g fill="#e1f3f1" stroke="currentColor" stroke-width="2.8" stroke-linejoin="round" stroke-linecap="round">'+glyph[type]+'</g></svg>';}
function renderBuilder(){
  const sel='<select class="inline-select" id="examples" aria-label="Example process"><option value="manufacturing">Continuous manufacturing</option><option value="pumping">Pumping &amp; piping</option><option value="recovery">Heat recovery</option><option value="custom">New blank process</option></select>';
  const common=['feed','product','mixer','splitter','heater','reactor','separator'];
  const tools=keys=>keys.map(k=>'<button draggable="true" class="tool" data-add="'+k+'">'+icon(k)+esc(definitions[k].label)+'</button>').join('');
  return header(config.name,'Inspect the process or edit equipment, then run the model.',sel+btn('Run simulation →','simulate','primary'))+'<div id="build-error">'+errorHTML()+'</div>'+
  '<div class="workspace" id="workspace"><aside class="panel toolbox"><h3>Add equipment</h3><div class="hint">Click or drag onto the canvas</div>'+tools(common)+detail('extra-equipment','More equipment',tools(Object.keys(definitions).filter(k=>!common.includes(k))))+'</aside><section class="panel workspace-center"><div class="canvas-bar"><span class="canvas-title">Process flowsheet</span><div class="actions">'+btn('Undo','undo','small')+btn('Pan','pan','small '+(panMode?'active-tool':''))+btn('−','zoomout','small')+btn('+','zoomin','small')+btn('Fit','fit','small')+'</div></div><div class="canvas-wrap" id="canvas-wrap"><svg id="flowsheet" role="img" aria-label="Interactive process flowsheet" class="flowsheet"></svg></div><div class="canvas-footer"><span id="connection-note">Select equipment to edit • Connect an output to an input</span><span id="zoom-label"></span></div></section><aside class="panel properties" id="properties" hidden></aside></div><div class="workspace-bottom"><span>Steady-state liquid-phase engineering model · illustrative inputs</span>'+'</div>'+detail('build-settings','Advanced model settings',renderModelSettings())+'<footer class="quiet-footer">Preliminary engineering prototype. Verify before industrial use.</footer>';
}
function renderModelSettings(){return '<div class="form-grid">'+field('Recycle relative tolerance',config.solver.tolerance,'solver.tolerance')+field('Maximum iterations',config.solver.maxIterations,'solver.maxIterations')+field('Relaxation factor',config.solver.relax,'solver.relax','0–1')+'</div>'+renderEconomicInputs();}

const portPosition=(n,dir,port)=>{
  if(n.type==='recycle'&&n.id==='REC')return {x:n.x+(dir==='in'?47:0),y:n.y+(dir==='out'?-42:0)};
  if(n.type==='splitter'&&n.id==='SP')return {x:n.x+(dir==='out'?(port==='out'?-47:47):0),y:n.y+(dir==='in'?-42:0)};
  if(n.type==='exchanger')return {x:n.x+(dir==='out'?47:-47),y:n.y+(port==='hot'?-18:18)};
  if(dir==='out'&&['separator','splitter'].includes(n.type))return {x:n.x+(port==='out'?47:0),y:n.y+(port==='out'?0:42)};
  return {x:n.x+(dir==='out'?47:-47),y:n.y};
};
function renderCanvas(){
  const svg=$('flowsheet');if(!svg)return; $('examples').value=currentExample;
  svg.setAttribute('viewBox',viewBox.x+' '+viewBox.y+' '+viewBox.w+' '+viewBox.h);
  const by=new Map(config.nodes.map(n=>[n.id,n]));
  const edgeHtml=config.edges.map(e=>{
    const n=by.get(e.from),m=by.get(e.to);if(!n||!m)return '';const a=portPosition(n,'out',e.out),b=n.type==='recycle'&&m.type==='mixer'?{x:m.x,y:m.y+42}:portPosition(m,'in',e.in);
    const back=b.x<=a.x, vertical=e.out!=='out'&&n.type!=='exchanger';
    let path,labelX,labelY;
    if(n.type==='recycle'&&m.type==='mixer'){const midY=(a.y+b.y)/2;path='M'+a.x+' '+a.y+' V'+midY+' H'+b.x+' V'+b.y;labelX=(a.x+b.x)/2+36;labelY=midY;}
    else if(n.type==='splitter'&&n.id==='SP'&&e.out==='out'&&m.type==='recycle'){const midX=(a.x+b.x)/2;path='M'+a.x+' '+a.y+' H'+midX+' V'+b.y+' H'+b.x;labelX=midX;labelY=(a.y+b.y)/2-24;}
    else if(n.type==='separator'&&e.out==='reject'&&m.type==='splitter'&&m.id==='SP'){const midY=(a.y+b.y)/2;path='M'+a.x+' '+a.y+' V'+midY+' H'+b.x+' V'+b.y;labelX=(a.x+b.x)/2+40;labelY=midY;}
    else if(n.type==='splitter'&&n.id==='SP'&&e.out==='branch'){const mid=(a.x+b.x)/2;path='M'+a.x+' '+a.y+' H'+mid+' V'+b.y+' H'+b.x;labelX=mid;labelY=(a.y+b.y)/2-24;}
    else if(vertical){const y=a.y+Math.max(24,(b.y-a.y)/2);path='M'+a.x+' '+a.y+' V'+y+' H'+(b.x-16)+' V'+b.y+' H'+b.x;labelX=(a.x+b.x)/2;labelY=y-23;}
    else if(back){const midY=(a.y+b.y)/2; const left=Math.min(a.x,b.x)-32;path='M'+a.x+' '+a.y+' H'+(a.x+14)+' V'+midY+' H'+left+' V'+b.y+' H'+b.x;labelX=left+42;labelY=midY-23;}
    else{const mid=(a.x+b.x)/2;path='M'+a.x+' '+a.y+' H'+mid+' V'+b.y+' H'+b.x;labelX=mid;labelY=(a.y+b.y)/2-24;}
    const chosen=selected?.kind==='edge'&&selected.id===e.id,s=latest?.ok?latest.result.streams[e.id]:null;
    return '<g class="edge" data-edge="'+esc(e.id)+'"><path d="'+path+'" fill="none" stroke="transparent" stroke-width="17"/><path d="'+path+'" fill="none" stroke="'+(chosen?'#e08b27':n.type==='recycle'?'#159897':'#567a88')+'" stroke-width="'+(chosen?3:2.5)+'" '+(n.type==='recycle'?'stroke-dasharray="6 4"':'')+' marker-end="url(#arrow)"/><rect x="'+(labelX-(s?33:17))+'" y="'+(labelY-11)+'" width="'+(s?66:34)+'" height="'+(s?27:15)+'" rx="4" fill="#f8fbfc" opacity=".74"/><text x="'+labelX+'" y="'+labelY+'" text-anchor="middle" font-size="10" font-weight="700" fill="#55707d">'+esc(e.id)+'</text>'+(s?'<text x="'+labelX+'" y="'+(labelY+12)+'" font-size="9" text-anchor="middle" fill="#087f85">'+num(s.mass,0)+' kg/h</text>':'')+'</g>';
  }).join('');
  const nodeHtml=config.nodes.map(n=>{
    const d=definitions[n.type];if(!d)return '';const chosen=selected?.kind==='node'&&selected.id===n.id;
    const phtml=['in','out'].flatMap(dir=>d[dir].map(p=>{
      const xy=portPosition(n,dir,p),on=connectedFrom?.id===n.id&&connectedFrom?.port===p&&dir==='out';
      const occupied=config.edges.some(e=>dir==='out'?e.from===n.id&&e.out===p:e.to===n.id&&e.in===p);
      return '<circle class="port" data-port="'+dir+'" data-node="'+esc(n.id)+'" data-portname="'+esc(p)+'" cx="'+xy.x+'" cy="'+xy.y+'" r="6.2" fill="'+(on?'#e08b27':dir==='in'?'#fff':'#0a9695')+'" stroke="'+(occupied?'#31566a':'#0a9695')+'" stroke-width="1.7"><title>'+esc(n.name+' '+p+' '+dir)+'</title></circle>';
    })).join('')+(n.type==='mixer'?'<circle class="port" data-port="in" data-node="'+esc(n.id)+'" data-portname="in" cx="'+n.x+'" cy="'+(n.y+42)+'" r="6.2" fill="#fff" stroke="#0a9695" stroke-width="1.7"><title>Recycle inlet</title></circle>':'');
    return '<g class="node" data-node="'+esc(n.id)+'" transform="translate('+n.x+' '+n.y+')"><rect x="-47" y="-42" width="94" height="84" rx="10" fill="'+(chosen?'#ddf4f0':'#fff')+'" stroke="'+(chosen?'#16a09d':'#d8e4e8')+'" stroke-width="'+(chosen?2:1.2)+'"/><g fill="'+(n.type==='product'?'#c6eee1':n.type==='purge'?'#fae7d4':'#ddf0ee')+'" stroke="#15566a" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round">'+glyph[n.type]+'</g><text x="0" y="'+(['mixer','separator'].includes(n.type)?-53:56)+'" text-anchor="middle" font-size="13" fill="#16394d" font-weight="700">'+esc(n.name.length>20?n.name.slice(0,19)+'…':n.name)+'</text></g>'+phtml;
  }).join('');
  svg.innerHTML='<defs><pattern id="grid" width="20" height="20" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="1" fill="#c5d5dd"/></pattern><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerUnits="strokeWidth" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0L10 5 0 10" fill="#567a88"/></marker></defs><rect x="-20000" y="-20000" width="40000" height="40000" fill="url(#grid)"/>'+edgeHtml+nodeHtml+(config.nodes.length?'':'<text x="480" y="270" text-anchor="middle" font-size="15" fill="#617c8a">Drag equipment from the toolbar or click to add.</text>');
  $('connection-note').textContent=connectedFrom?'Select an inlet port · Esc to cancel':'Select equipment or a stream to inspect · Connect filled outlet to hollow inlet';
  $('zoom-label').textContent=num(960/viewBox.w*100,0)+'% · '+config.nodes.length+' equipment · '+config.edges.length+' streams';
}
const propertyLabels={flow:['Mass flow','kg/h'],T:['Temperature','°C'],P:['Absolute pressure','kPa abs'],eff:['Pump efficiency','0–1'],length:['Pipe length','m'],diameter:['Inside diameter','m'],roughness:['Absolute roughness','m'],viscosity:['Dynamic viscosity','Pa·s'],K:['Minor loss coefficient','—'],elevation:['Elevation change','m'],fraction:['Main outlet fraction','0–1'],area:['Heat transfer area','m²'],U:['Overall U','kW/(m²·K)'],volume:['Reactor volume','m³']};
const equipmentNotes={feed:'Mass fractions must sum to 1. Edit component properties in Advanced model settings.',product:'A product outlet contributes to revenue. Mark it as waste if it is sent to disposal.',mixer:'All connected inlet streams are mixed at mass-weighted sensible enthalpy and the lowest inlet pressure.',splitter:'Main outlet (right) receives this fraction. Branch (bottom) receives the remainder; both have the same composition.',pump:'Ideal incompressible pressure rise; shaft power = flow × pressure rise / efficiency. Neglects fluid temperature rise.',pipe:'Darcy–Weisbach, transition interpolation, minor losses and elevation. Pressure is absolute; nonpositive outlet pressure is invalid.',heater:'An imposed outlet temperature determines required heating or cooling duty.',exchanger:'Counter-current effectiveness–NTU; separate hot and cold ports. No environmental losses or pressure drop.',reactor:'Isothermal, constant-density first-order parallel reactions with one common reactant. Stoichiometry must conserve mass.',separator:'Component recovery fractions to main outlet (right); remainder leaves bottom outlet.',recycle:'Tear stream with damped fixed-point convergence. Connect from recycle branch back to a mixer.',purge:'Final waste outlet. To control purge rate, use a splitter upstream.'};
function streamRows(s,detailed=false){
  const rows=detailed?[['Molar flow',num(s.molar,3)+' kmol/h'],['Density',num(s.density,2)+' kg/m³'],['Specific heat',num(s.cp,3)+' kJ/(kg·K)'],['Sensible enthalpy flow',num(s.H,3)+' kW'],...config.components.map((c,i)=>[c.name,num(s.m[i],3)+' kg/h · '+pct(s.fractions[i])])]:[['Mass flow',num(s.mass,2)+' kg/h'],['Temperature',num(s.T,2)+' °C'],['Pressure',num(s.P,2)+' kPa abs']];
  return rows.map(([k,v])=>'<div><span>'+esc(k)+'</span><b>'+esc(v)+'</b></div>').join('');
}
function renderProperties(){
  const panel=$('properties');if(!panel)return;
  panel.querySelectorAll('details[data-detail]').forEach(d=>d.open?opened.add(d.dataset.detail):opened.delete(d.dataset.detail));
  panel.hidden=!selected;$('workspace').classList.toggle('has-selection',!!selected);
  if(!selected){panel.innerHTML='';return;}
  const close=btn('×','closeprops','small icon-close');
  if(selected.kind==='edge'){
    const e=config.edges.find(q=>q.id===selected.id);if(!e){selected=null;renderProperties();return;}
    const st=latest?.ok?latest.result.streams[e.id]:null;
    panel.innerHTML='<div class="props-title"><div><small>Material stream</small><strong>'+esc(e.id)+'</strong></div>'+close+'</div><p class="props-text">'+esc(config.nodes.find(n=>n.id===e.from)?.name+' → '+config.nodes.find(n=>n.id===e.to)?.name)+'</p>'+(st?'<div class="props-rows main-values">'+streamRows(st)+'</div>'+detail('stream-advanced','Advanced Settings','<div class="props-rows">'+streamRows(st,true)+'</div>'):'<p class="hint">Run the simulation to calculate this stream.</p>')+'<div class="props-bottom">'+btn('Delete stream','delete','small danger')+'</div>';return;
  }
  const n=config.nodes.find(v=>v.id===selected.id);if(!n){selected=null;renderProperties();return;}const p=n.p;
  const basic={feed:['flow','T','P'],pump:['P','eff'],pipe:['length','diameter'],heater:['T'],reactor:['T','volume'],splitter:['fraction'],exchanger:['area','U']};
  let content='<div class="props-title"><div><small>'+esc(definitions[n.type].label)+'</small><strong>'+esc(n.name)+'</strong></div>'+close+'</div>';
  let advanced=field('Equipment name',n.name,'name','','text');
  for(const [k,v] of Object.entries(p)){if(propertyLabels[k]&&typeof v==='number'){const [l,u]=propertyLabels[k];const f=field(l,v,'node.'+k,u);if((basic[n.type]||[]).includes(k))content+=f;else advanced+=f;}}
  if(n.type==='pump')content+='<p class="hint">Efficiency is entered as a fraction.</p>';
  if(n.type==='splitter')content+='<p class="hint">The remaining fraction leaves through the branch.</p>';
  if(n.type==='product')content+=selectField('Outlet category',p.role,'node.role',[['product','Saleable product'],['waste','Waste disposal']]);
  if(n.type==='feed'||n.type==='separator'){
    const key=n.type==='feed'?'fractions':'recoveries';
    const comp='<div class="subheading">'+(key==='fractions'?'Mass fractions':'Component recovery fractions')+'</div>'+config.components.map((c,i)=>field(c.name,p[key][i],'node.'+key+'.'+i,'0–1')).join('')+(key==='fractions'?'<div class="hint">Total = '+num(sum(p[key]),4)+' (must equal 1)</div>':'');
    if(key==='fractions')advanced+=comp;else content+=comp;
  }
  if(n.type==='reactor'){
    advanced+=selectField('Common reactant',p.reactant,'node.reactant',config.components.map((c,i)=>[i,c.name]))+'<div class="subheading">Parallel first-order reactions</div>';
    advanced+=p.reactions.map((r,j)=>'<div class="reaction">'+field('Reaction name',r.name,'node.reactions.'+j+'.name','','text')+field('Reference rate constant',r.kRef,'node.reactions.'+j+'.kRef','h⁻¹')+field('Reference temperature',r.Tref,'node.reactions.'+j+'.Tref','°C')+field('Activation energy',r.E,'node.reactions.'+j+'.E','kJ/mol')+field('Reaction enthalpy',r.dH,'node.reactions.'+j+'.dH','kJ/mol')+'<span class="hint">Stoichiometric coefficients (reactant −1)</span>'+config.components.map((c,i)=>field(c.name,r.nu[i],'node.reactions.'+j+'.nu.'+i)).join('')+'<button class="btn small danger" data-remove-reaction="'+j+'">Remove reaction</button></div>').join('')+btn('+ Add reaction','addreaction','small');
  }
  if(!(basic[n.type]||[]).length&&!['product','separator'].includes(n.type))content+='<p class="hint">'+esc(equipmentNotes[n.type])+'</p>';
  const r=latest?.ok?latest.result.equipment[n.id]:null;
  if(r){const rows=[...(r.heat!==0?[['Thermal duty',num(r.heat,3)+' kW']]:[]),...(r.power!==0?[['Electrical power',num(r.power,3)+' kW']]:[]),...Object.entries(r.metrics).filter(([k,v])=>typeof v==='number').map(([k,v])=>[k,num(v,4)])];if(rows.length)advanced+='<div class="subheading">Calculated performance</div><div class="props-rows">'+rows.map(([k,v])=>'<div><span>'+esc(k)+'</span><b>'+esc(v)+'</b></div>').join('')+'</div>';}
  content+=detail('equipment-advanced-'+n.id,'Advanced Settings',advanced+'<p class="hint">'+esc(equipmentNotes[n.type])+'</p>')+'<div class="props-bottom">'+btn('Delete equipment','delete','small danger')+'</div>';
  panel.innerHTML=content;
}

function svgPoint(e){const svg=$('flowsheet');if(!svg)return null;const pt=svg.createSVGPoint();pt.x=e.clientX;pt.y=e.clientY;return pt.matrixTransform(svg.getScreenCTM().inverse());}
let drag=null;
function pointerDown(e){
  const svg=e.target.closest('#flowsheet');if(!svg||e.button!==0||busy)return;
  const port=e.target.closest('[data-port]'),node=e.target.closest('.node'),edge=e.target.closest('.edge');
  if(port&&!panMode){const id=port.dataset.node,p=port.dataset.portname,dir=port.dataset.port;
    if(dir==='out'){if(config.edges.some(e=>e.from===id&&e.out===p)){toast('This outlet already has a stream. Delete it first or use a splitter.');return;}connectedFrom={id,port:p};selected={kind:'node',id};}
    else if(connectedFrom){const to=config.nodes.find(n=>n.id===id);if(id===connectedFrom.id){toast('Connect to a different equipment item.');return;}if(!definitions[to.type].multiple&&config.edges.some(e=>e.to===id&&e.in===p)){toast('This inlet already has a stream.');return;}remember();const streamId=uniqueId('S',config.edges);config.edges.push(connect(streamId,connectedFrom.id,id,connectedFrom.port,p));connectedFrom=null;selected={kind:'edge',id:streamId};changed();}
    else toast('First click an output port (filled circle).');renderCanvas();renderProperties();return;
  }
  if(panMode||(!node&&!edge&&e.shiftKey)){const p=svgPoint(e);drag={kind:'pan',x:e.clientX,y:e.clientY,previous:{...viewBox},scale:viewBox.w/svg.getBoundingClientRect().width};e.preventDefault();return;}
  if(node){selected={kind:'node',id:node.dataset.node};connectedFrom=null;const n=config.nodes.find(n=>n.id===selected.id);renderProperties();renderCanvas();const pt=svgPoint(e);drag={kind:'node',id:n.id,dx:pt.x-n.x,dy:pt.y-n.y,backup:copy(config),moved:false};e.preventDefault();}
  else if(edge){selected={kind:'edge',id:edge.dataset.edge};connectedFrom=null;renderCanvas();renderProperties();}
  else {selected=null;connectedFrom=null;renderCanvas();renderProperties();}
}
function pointerMove(e){if(!drag)return;if(drag.kind==='pan'){viewBox.x=drag.previous.x-(e.clientX-drag.x)*drag.scale;viewBox.y=drag.previous.y-(e.clientY-drag.y)*drag.scale;renderCanvas();}
  else {const pt=svgPoint(e),n=config.nodes.find(n=>n.id===drag.id);if(!pt||!n)return;const x=Math.round((pt.x-drag.dx)/5)*5,y=Math.round((pt.y-drag.dy)/5)*5;if(Math.abs(x-n.x)+Math.abs(y-n.y)>0){drag.moved=true;n.x=x;n.y=y;renderCanvas();}}}
function pointerUp(){if(drag?.kind==='node'&&drag.moved){undo.push(drag.backup);if(undo.length>40)undo.shift();}drag=null;}
function uniqueId(prefix,arr){let i=1;while(arr.some(n=>n.id===prefix+i))i++;return prefix+i;}
function addNode(type,point){if(!definitions[type])return;remember();const id=uniqueId(type==='separator'?'SEP':type==='splitter'?'SP':type==='recycle'?'REC':type==='exchanger'?'HX':type==='reactor'?'R':type==='pump'?'PU':type==='pipe'?'PI':type==='heater'?'H':type==='mixer'?'M':type==='feed'?'F':type==='purge'?'W':'P',config.nodes);const occupied=(x,y)=>config.nodes.some(n=>Math.abs(n.x-x)<125&&Math.abs(n.y-y)<120);let spot=point;if(!spot){const cols=Math.max(1,Math.floor(viewBox.w/155));const rows=Math.max(1,Math.floor(viewBox.h/145));for(let j=0;j<rows&&!spot;j++)for(let i=0;i<cols&&!spot;i++){const x=viewBox.x+85+i*155,y=viewBox.y+Math.min(160,viewBox.h*.32)+j*145;if(y<viewBox.y+viewBox.h-65&&!occupied(x,y))spot={x,y};}if(!spot)spot={x:Math.max(viewBox.x+85,...config.nodes.map(n=>n.x+155)),y:viewBox.y+viewBox.h*.4};}const {x,y}=spot;const node=makeNode(id,type,definitions[type].label,x,y);if(type==='feed')node.p.fractions=config.components.map((_,i)=>i===0?1:0);if(type==='separator')node.p.recoveries=config.components.map(()=>.5);if(type==='reactor'){node.p.reactant=0;const nu=config.components.map(()=>0);nu[0]=-1;if(config.components.length>1)nu[1]=config.components[0].mw/config.components[1].mw;node.p.reactions=config.components.length>1?[{name:'A → B',nu,kRef:1,E:30,Tref:75,dH:0}]:[];}config.nodes.push(node);selected={kind:'node',id};changed();}
function fit(){if(!config.nodes.length){viewBox={x:0,y:0,w:960,h:540};return;}const xlo=Math.min(...config.nodes.map(n=>n.x))-95,xhi=Math.max(...config.nodes.map(n=>n.x))+95,ylo=Math.min(...config.nodes.map(n=>n.y))-100,yhi=Math.max(...config.nodes.map(n=>n.y))+100;const w=Math.max(480,xhi-xlo,(yhi-ylo)*960/540),h=w*540/960;viewBox={x:(xlo+xhi-w)/2,y:(ylo+yhi-h)/2,w,h};}
function zoom(f){const w=Math.max(250,Math.min(4000,viewBox.w*f)),h=w*540/960;viewBox={x:viewBox.x+(viewBox.w-w)/2,y:viewBox.y+(viewBox.h-h)/2,w,h};renderCanvas();}
function chart(rows,key,label,xlabel,xkey='x'){
  const W=680,H=250,M={l:72,r:24,t:20,b:49};
  const valid=rows.filter(r=>Number.isFinite(r[xkey])&&Number.isFinite(key==='value'?r.value:r.metrics?.[key]));
  if(!valid.length)return '<div class="empty">No converged data points to plot.</div>';
  const value=r=>key==='value'?r.value:r.metrics[key],xs=valid.map(r=>r[xkey]),ys=valid.map(value),xmin=Math.min(...xs),xmax=Math.max(...xs),ymin=Math.min(...ys),ymax=Math.max(...ys),dx=xmax-xmin||1,dy=ymax-ymin||Math.max(Math.abs(ymax)*.1,1);
  const X=x=>M.l+(x-xmin)/dx*(W-M.l-M.r),Y=y=>H-M.b-(y-ymin)/dy*(H-M.t-M.b);
  const ticks=Array.from({length:5},(_,i)=>{const y=ymin+dy*i/4,x=xmin+dx*i/4;return '<line x1="'+M.l+'" y1="'+Y(y)+'" x2="'+(W-M.r)+'" y2="'+Y(y)+'" stroke="#dce6eb"/><text x="'+(M.l-9)+'" y="'+(Y(y)+4)+'" font-size="10" text-anchor="end" fill="#607785">'+esc(key==='value'?compact(y):metricFormat(key,y))+'</text><text x="'+X(x)+'" y="'+(H-M.b+19)+'" font-size="10" text-anchor="middle" fill="#607785">'+num(x,3)+'</text>';}).join('');
  let lines='',previous=null;for(const r of rows){if(!valid.includes(r)){previous=null;continue;}if(previous){lines+='<line x1="'+X(previous[xkey])+'" y1="'+Y(value(previous))+'" x2="'+X(r[xkey])+'" y2="'+Y(value(r))+'" stroke="'+(r.feasible===false||previous.feasible===false?'#d08d44':'#0b8c89')+'" stroke-width="2.3" '+(r.feasible===false||previous.feasible===false?'stroke-dasharray="5 3"':'')+'/>';}previous=r;}
  const points=valid.map(r=>'<circle cx="'+X(r[xkey])+'" cy="'+Y(value(r))+'" r="3.5" fill="'+(r.feasible===false?'#d08d44':'#0b8c89')+'"><title>'+esc(xlabel+': '+num(r[xkey],4)+' · '+label+': '+num(value(r),4)+(r.feasible===false?' · Infeasible':''))+'</title></circle>').join('');
  return '<svg class="chart" viewBox="0 0 '+W+' '+H+'" role="img" aria-label="'+esc(label+' against '+xlabel)+'">'+ticks+'<path d="M'+M.l+' '+M.t+' V'+(H-M.b)+' H'+(W-M.r)+'" stroke="#a9bec7" stroke-width="1.2" fill="none"/>'+lines+points+'<text x="'+((W-M.r+M.l)/2)+'" y="'+(H-6)+'" text-anchor="middle" fill="#607785" font-size="11" font-weight="600">'+esc(xlabel)+'</text></svg>';
}
function emptyResults(){return errorHTML()+'<div class="panel section"><div class="empty"><h2>Run the process model</h2><p>Simulation results are calculated only after all connected equipment and specifications are valid.</p>'+btn('Run simulation','simulate','primary')+'</div></div>';}
const metricLabel=k=>({productMass:'Product throughput',production:'Production rate',yield:'Product yield',energy:'Energy consumption',cost:'Annual operating cost',margin:'Annual contribution margin',carbon:'Utility-related emissions',purity:'Product purity'}[k]||metricDefs[k]?.[0]||k);
const metricUnit=k=>k==='productMass'?'kg/h':metricDefs[k]?.[1]||'';
function displayMetric(k,v){if(v==null||!Number.isFinite(v))return '—';if(k==='productMass'||k==='production')return num(v,1)+' kg/h';if(k==='energy')return num(v,2)+' kW';if(k==='carbon')return num(v/1000,2)+' t CO₂e/yr';if(k==='margin'||k==='cost'||k==='utility')return currency(v);if(k==='yield'||k==='purity'||k==='conversion')return pct(v);return metricFormat(k,v)+(metricUnit(k)&&!['fraction','mol/mol','$/yr'].includes(metricUnit(k))?' '+metricUnit(k):'');}
function metricCards(m){return '<div class="cards primary-metrics" style="--columns:'+primaryMetricKeys().length+'">'+primaryMetricKeys().map(k=>kpi(metricLabel(k),displayMetric(k,m[k]),({production:'Target product component',productMass:'Total product outlet mass',yield:'Net target moles / fresh reactant moles',energy:'Heating + cooling + electrical',cost:'Feed, purchased utilities and disposal'}[k]||''))).join('')+'</div>';}
function residualTable(r){return table(['Balance','Residual','Unit'],[['Total mass',num(r.residuals.mass,8),'kg/h'],...config.components.map((c,i)=>['Component '+esc(c.name),num(r.residuals.components[i],8),'kg/h']),['Sensible + reaction heat',num(r.residuals.energy,8),'kW']]);}
function bars(rows){const max=Math.max(...rows.map(r=>Math.abs(r[1])),1);return rows.map(([l,v,fmt])=>'<div class="bar-row"><span>'+esc(l)+'</span><div class="bar-track"><div class="bar-fill" style="width:'+Math.abs(v)/max*100+'%"></div></div><b>'+esc(fmt?fmt(v):num(v,2))+'</b></div>').join('');}
function renderResults(){
  let h=header('Simulation results',config.name,btn('Optimize process →','goopt','primary'));
  if(!latest?.ok)return h+emptyResults()+detail('sim-assumptions','Model settings & assumptions',renderModelSettings());
  const r=latest.result,m=latest.metrics;
  h+=metricCards(m);
  h+='<p class="results-note">Calculated from illustrative process inputs, utility prices and property estimates.</p>';
  const streamTable=table(['Stream','From → to','kg/h','kmol/h','°C','kPa abs','kg/m³','Cp kJ/kg K','H kW',...config.components.map(c=>c.name+' kg/h')],config.edges.map(e=>{let st=r.streams[e.id];return [esc(e.id),esc(config.nodes.find(n=>n.id===e.from).name+' → '+config.nodes.find(n=>n.id===e.to).name),num(st.mass),num(st.molar,3),num(st.T),num(st.P),num(st.density),num(st.cp,3),num(st.H,3),...st.m.map(x=>num(x,3))];}));
  const equipmentTable=table(['Equipment','Heating + / cooling − (kW)','Shaft power (kW)','Key calculated values'],config.nodes.map(n=>{let q=r.equipment[n.id];return [esc(n.name),num(q.heat,3),num(q.power,3),esc(Object.entries(q.metrics).filter(([,v])=>typeof v==='number').map(([k,v])=>k+': '+num(v,4)).join(' · ')||'—')];}));
  const rec=config.nodes.some(n=>n.type==='recycle');
  const utilityRows=[['Electrical',m.electric],['Heating',m.heating],['Cooling',m.cooling]].filter(([,v])=>v!==0);
  const perf=[...(hasReactor()?[['First CSTR conversion',pct(m.singlePass)],['Net target molar yield',pct(m.yield)],['Overall reactant conversion',pct(m.conversion)],['Product purity',pct(m.purity)]]:[]),...(hasProduct()?[['Saleable stream mass',num(m.productMass)+' kg/h'],['Minimum delivery pressure',num(m.minDeliveryP)+' kPa abs']]:[]),['Fresh feed mass',num(m.massIn)+' kg/h'],...(hasWaste()?[['Waste mass',num(m.wasteRate)+' kg/h']]:[])];
  h+='<div class="disclosure-list">'+detail('sim-econ','Cost & environmental impact',renderEconomicResults(m),'Annual estimates')+detail('sim-stream','Material stream details',streamTable,config.edges.length+' streams')+detail('sim-equip','Equipment calculations',equipmentTable,config.nodes.length+' equipment')+detail('sim-engine','Engineering balances & performance', '<div class="content-grid equal"><div><h3>Mass and energy closure</h3>'+residualTable(r)+'</div><div><h3>Process performance</h3>'+table(['Measure','Value'],perf)+(utilityRows.length?'<h3 style="margin-top:16px">Utility load (kW)</h3>'+bars(utilityRows):'')+'</div></div>'+(rec?'<h3>Recycle convergence</h3>'+chart(r.history.map((x,i)=>({x:i+1,value:Math.log10(Math.max(x,1e-14)),feasible:true})),'value','log10(relative residual)','Iteration')+'<div class="hint">Final relative tear-stream residual: '+r.history.at(-1).toExponential(2)+'</div>':''))+detail('sim-assumptions','Model settings & assumptions',renderModelSettings()+assumptions)+detail('advanced-sensitivity','Advanced analysis · sensitivity sweep',renderSensitivity(),'Optional')+'</div>';
  return h+'<footer class="quiet-footer">Engineering prototype for preliminary analysis. No guarantee of industrial performance.</footer>';
}

function variableOptions(key){return availableVariables(config).map(v=>'<option value="'+esc(v.id+'|'+v.key)+'" '+(v.id+'|'+v.key===key?'selected':'')+'>'+esc(v.label+' ['+v.unit+']')+'</option>').join('');}
function variableFrom(key){const [id,k]=key.split('|');return availableVariables(config).find(v=>v.id===id&&v.key===k);}
function optsMetric(key){return Object.entries(metricDefs).map(([k,[l,u]])=>'<option value="'+k+'" '+(key===k?'selected':'')+'>'+esc(l+' ('+u+')')+'</option>').join('');}
function optimizationBody(){
  const obj=optResult;
  if(optError)return '<div class="alert error"><b>Optimization failed.</b> '+esc(optError)+'</div>';
  if(!obj)return '';
  if(!obj.best)return '<div class="alert error"><b>No feasible solution found.</b> '+obj.count+' candidates evaluated; '+obj.rejected+' were infeasible or failed. Adjust the bounds or constraints in Advanced Settings.</div>';
  const m=obj.best.assessment.metrics,b=obj.base.metrics,best=obj.best,k=obj.objective,delta=b?m[k]-b[k]:null,lower=metricDefs[k][2]==='min',improvement=delta==null?null:(lower?-delta:delta);
  const relative=improvement!=null&&b[k]!==0?improvement/Math.abs(b[k]):null;
  const headline=improvement==null?'Best feasible result':improvement>1e-9?(lower&&['cost','utility'].includes(k)?'Potential annual cost savings':lower?'Potential reduction':'Potential improvement'):Math.abs(improvement)<=1e-9?'No improvement found':'Best feasible result is worse than baseline';
  const ordered=[k,...primaryMetricKeys(),...(hasRevenue()?['margin']:[]),...(hasReactor()&&hasProduct()?['purity']:[]),...(hasUtility()?['carbon']:[])].filter((v,i,a)=>a.indexOf(v)===i);
  const val=(key,v)=>displayMetric(key,v);
  const change=(key,x,y)=>x==null||!Number.isFinite(x)?'—':(y-x>0?'+':'')+(['yield','purity','conversion'].includes(key)?num((y-x)*100,1)+' pp':displayMetric(key,y-x));
  const compare=keys=>table(['Performance metric','Original','Optimized','Change'],keys.map(key=>{const x=b?.[key],y=m[key];const d=x==null?null:y-x;const dir=metricDefs[key]?.[2],positive=d!=null&&(dir==='min'?d<0:dir==='max'?d>0:false);return [esc(metricLabel(key)),esc(val(key,x)),'<strong>'+esc(val(key,y))+'</strong>','<span class="'+(positive?'pass':'')+'">'+esc(change(key,x,y))+'</span>'];}));
  const warnings=(!obj.base.ok?'<div class="alert error">Original simulation failed: '+esc(obj.base.error)+'</div>':!obj.base.feasible?'<div class="alert"><b>Original conditions violate:</b> '+esc(obj.base.checks.filter(c=>!c.pass).map(c=>metricDefs[c.metric][0]).join(', '))+'.</div>':'')+(!best.assessment.feasible?'<div class="alert error">The candidate violates constraints and cannot be applied.</div>':'');
  let h='<section class="panel outcome"><div class="outcome-top"><div><div class="eyebrow">Optimization result</div><h2>'+esc(headline)+'</h2><p class="hint">Best feasible candidate found · estimates based on current assumptions</p></div><div class="outcome-gain"><strong>'+esc(relative!=null?(relative>=0?'+':'')+pct(relative):improvement==null?val(k,m[k]):val(k,improvement))+'</strong><span>'+esc(metricLabel(k))+'</span></div></div>'+warnings+'<div class="comparison-hero"><div><span>Original</span><strong>'+esc(val(k,b?.[k]))+'</strong></div><span class="compare-arrow">→</span><div><span>Optimized</span><strong>'+esc(val(k,m[k]))+'</strong></div></div>'+compare(ordered)+'<div class="outcome-footer"><span class="pass">✓ All candidate constraints satisfied</span><div class="actions">'+btn('Restore original','restoreopt','ghost')+btn('Apply optimized conditions','applyopt','primary')+'</div></div></section>';
  const extraKeys=['conversion','electric','heating','cooling','wasteRate','carbon','maxP','minDeliveryP'].filter(x=>!ordered.includes(x)).filter(x=>x!=='conversion'||hasReactor()).filter(x=>x!=='wasteRate'||hasWaste());
  h+=detail('opt-details','Detailed optimization results','<div class="hint">'+obj.feasible+' / '+obj.count+' evaluations satisfied constraints. '+obj.rejected+' rejected. Approximate bounded search, not a certified global optimum.</div><h3>Operating conditions</h3>'+table(['Variable','Original','Optimized'],obj.variables.map((v,i)=>[esc(v.label),num(obj.baseConfig.nodes.find(n=>n.id===v.id).p[v.key],4)+' '+esc(v.unit),'<strong>'+num(best.values[i],4)+' '+esc(v.unit)+'</strong>']))+'<h3>Constraint checks</h3>'+(best.assessment.checks.length?table(['Constraint','Limit','Best','Status'],best.assessment.checks.map(c=>[esc(metricDefs[c.metric][0]),(c.op==='min'?'≥ ':'≤ ')+metricFormat(c.metric,c.limit),metricFormat(c.metric,c.value),'<span class="'+(c.pass?'pass':'fail')+'">'+(c.pass?'Pass':'Fail')+'</span>'])):'<p class="hint">No additional constraints configured.</p>')+(extraKeys.length?'<h3>Additional performance metrics</h3>'+compare(extraKeys):'')+'<h3>Best-so-far optimization history</h3>'+chart(obj.history.map(r=>({...r,feasible:true})),'value',metricDefs[k][0],'Evaluation','evaluation')+btn('Export comparison CSV','csvopt','small'),'Candidate count, bounds & convergence');
  return h;
}
function defaultRange(v){const step=Math.max(Math.abs(v.value)*.2,(v.max-v.min)*.0001,.0001);return {key:v.id+'|'+v.key,lower:Math.max(v.min,v.value-step),upper:Math.min(v.max,v.value+step)};}
function renderOptimization(){
  const available=availableVariables(config);
  variableRows=variableRows.filter(r=>variableFrom(r.key));
  const objectiveOptions=['margin','production','yield','cost','energy','wasteRate','carbon'].filter(k=>k!=='yield'||hasReactor()).filter(k=>k!=='margin'||hasRevenue()).filter(k=>k!=='production'||hasProduct()).filter(k=>k!=='wasteRate'||hasWaste()).filter(k=>!['energy','carbon'].includes(k)||hasUtility()).map(k=>[k,metricLabel(k)+(metricDefs[k][2]==='max'?' · maximize':' · minimize')]);
  if(!objectiveOptions.some(([key])=>key===objective))objective=objectiveOptions[0]?.[0]||'cost';
  const variableChoices=available.map(v=>{const key=v.id+'|'+v.key;return '<label class="choice"><input type="checkbox" data-variable="'+esc(key)+'" '+(variableRows.some(r=>r.key===key)?'checked':'')+'><span>'+esc(v.label)+' <small>'+esc(v.unit)+'</small></span></label>';}).join('');
  const chosen=variableRows.map(r=>'<span class="variable-chip"><span class="check-mark">✓</span>'+esc(variableFrom(r.key).label)+'</span>').join('');
  const constraintRows='<div class="constraint-row form-head"><span>Metric</span><span>Condition</span><span>Limit</span><span></span></div>'+constraints.map((r,i)=>'<div class="constraint-row"><select data-bind="constraint.'+i+'.metric">'+optsMetric(r.metric)+'</select><select data-bind="constraint.'+i+'.op"><option value="min" '+(r.op==='min'?'selected':'')+'>≥ min</option><option value="max" '+(r.op==='max'?'selected':'')+'>≤ max</option></select><input type="number" step="any" data-bind="constraint.'+i+'.limit" value="'+esc(r.limit)+'" aria-label="Constraint limit"><button class="x-btn" data-delcon="'+i+'" aria-label="Remove constraint">×</button></div>').join('')+btn('+ Add constraint','addcon','small');
  const ranges='<div class="bounds-table"><div class="bound-row form-head"><span>Variable [unit]</span><span>Lower</span><span>Upper</span></div>'+variableRows.map((r,i)=>'<div class="bound-row"><span>'+esc(variableFrom(r.key).label+' ['+variableFrom(r.key).unit+']')+'</span><input type="number" step="any" data-bind="var.'+i+'.lower" value="'+esc(r.lower)+'" aria-label="Lower bound"><input type="number" step="any" data-bind="var.'+i+'.upper" value="'+esc(r.upper)+'" aria-label="Upper bound"></div>').join('')+'</div>';
  const baseWarnings=latest?.ok?constraints.filter(c=>c.op==='min'?latest.metrics[c.metric]<c.limit-1e-8:latest.metrics[c.metric]>c.limit+1e-8):[];
  const constraintsSummary=constraints.map(c=>metricLabel(c.metric)+' '+(c.op==='min'?'≥ ':'≤ ')+displayMetric(c.metric,c.limit)).join(' · ');
  return header('Optimize the process',config.name)+errorHTML()+(baseWarnings.length?'<div class="alert"><b>Original conditions violate:</b> '+esc(baseWarnings.map(c=>metricLabel(c.metric)).join(', '))+'. Search will exclude infeasible candidates.</div>':'')+
    '<section class="panel opt-setup"><div class="opt-steps"><div class="opt-step"><span class="step-number">1</span><h3>Select an objective</h3>'+selectField('Objective',objective,'objective',objectiveOptions)+'</div><div class="opt-step"><span class="step-number">2</span><h3>Choose operating variables</h3><div class="chip-stack">'+(chosen||'<p class="hint">Select at least one variable.</p>')+'</div>'+detail('choose-variables','Change variables','<div class="choice-list">'+variableChoices+'</div><p class="hint">Select up to four variables.</p>')+'</div><div class="opt-step"><span class="step-number">3</span><h3>Run optimization</h3><p class="hint">Search feasible operating conditions using the current process model.</p>'+btn(busy?'Searching…':'Run optimization →','optimize','primary')+'<div id="opt-progress"></div></div></div>'+
    '<div class="opt-settings">'+detail('opt-settings','Advanced Settings', '<p class="hint">Bounds and process constraints are preconfigured for example processes. Fractions use decimals, e.g. 0.85 for 85%.</p><h3>Variable bounds</h3>'+ranges+'<h3>Operating constraints</h3>'+constraintRows, constraints.length?constraints.length+' constraints':'No additional constraints')+(constraintsSummary?'<div class="constraint-summary">'+esc(constraintsSummary)+'</div>':'')+'</div></section><div id="opt-output">'+optimizationBody()+'</div>'+detail('advanced-sensitivity','Advanced analysis · sensitivity sweep',renderSensitivity(),'Optional')+'<footer class="quiet-footer">The search finds the best candidate evaluated. It does not guarantee a global optimum or actual savings.</footer>';
}

function renderEconomicResults(m){
  if(!m)return '<p class="hint">Run the model to calculate financial and environmental results.</p>';
  const costs=[['Raw materials',m.raw,currency],['Utilities',m.utility,currency],['Waste disposal',m.disposal,currency]].filter(([,v])=>v!==0);
  const money=[...(hasRevenue()?[['Revenue',currency(m.revenue)],['Annual contribution margin',currency(m.margin)]]:[]),['Modeled annual operating cost',currency(m.cost)],...(m.capital>0?[['Capital input',currency(m.capital)],['Simple capital / contribution',m.payback==null?'—':num(m.payback,2)+' years']]:[])];
  const environmental=[...(hasUtility()?[['Utility-related CO₂e',num(m.carbon/1000,2)+' t/yr'],['Energy intensity',num(m.energyIntensity,4)+' kWh/kg target']]:[]),...(hasProduct()?[['Material utilization',pct(m.utilization)]]:[]),...(hasWaste()?[['Waste generated',num(m.wasteRate)+' kg/h'],['Waste intensity',num(m.wasteIntensity,4)+' kg/kg target']]:[])];
  return '<div class="content-grid equal"><div><h3>Annual cost breakdown</h3>'+bars(costs)+table(['Measure','Annual'],money)+'</div><div><h3>Environmental estimates</h3>'+table(['Measure','Value'],environmental)+'</div></div><p class="hint">Contribution margin excludes labor, tax, maintenance, overhead, depreciation, and financing. Utility-related emissions exclude embodied and direct process emissions.</p>';
}
function renderEconomicInputs(){
  const e=config.economics;let h='';
  const econFields=[['Annual operating hours','hours','h/yr'],['Electricity','electricity','$/kWh'],['Heating utility','heating','$/kWh thermal'],['Cooling utility','cooling','$/kWh thermal'],['Waste disposal','waste','$/kg'],['Optional capital investment','capital','$'],['Electrical emissions','electricCO2','kg CO₂e/kWh'],['Heating emissions','heatCO2','kg CO₂e/kWh thermal'],['Cooling emissions','coolCO2','kg CO₂e/kWh thermal']];
  h+='<div class="panel section"><h2>Economic &amp; emissions assumptions</h2><div class="form-grid">'+econFields.map(([l,k,u])=>field(l,e[k],'econ.'+k,u)).join('')+selectField('Target product component',e.productIndex,'econ.productIndex',config.components.map((c,i)=>[i,c.name]))+selectField('Reference reactant component',e.reactantIndex,'econ.reactantIndex',config.components.map((c,i)=>[i,c.name]))+'</div><div class="hint" style="margin-top:12px">Changes invalidate the previous simulation until it is run again. Prices and factors are illustrative, not live market data.</div></div>';
  h+='<div class="panel section"><div class="section-head"><h2>Components &amp; material prices</h2>'+btn('+ Add component','addcomponent','small')+'</div><p class="hint">Edit component names and constant liquid properties. Molecular weights must make the entered stoichiometry mass balanced. New components start at zero feed fraction and zero recovery.</p>'+table(['Component','MW kg/kmol','Cp kJ/kg K','Density kg/m³','Raw material $/kg','Product $/kg'],config.components.map((c,i)=>['<input type="text" data-bind="comp.'+i+'.name" value="'+esc(c.name)+'" aria-label="Component name">',...['mw','cp','density'].map(k=>'<input type="number" step="any" data-bind="comp.'+i+'.'+k+'" value="'+esc(c[k])+'" aria-label="'+k+'">'),...['rawPrices','productPrices'].map(k=>'<input type="number" step="any" data-bind="econ.'+k+'.'+i+'" value="'+esc(e[k][i])+'" aria-label="'+k+'">')]))+'</div>';
  return h;
}
function renderSensitivity(){
  if(!variableFrom(sweepVar))sweepVar=availableVariables(config)[0]?availableVariables(config)[0].id+'|'+availableVariables(config)[0].key:'';
  const rows=sensitivity?.rows,sv=sensitivity?.variable;
  return (sweepError?'<div class="alert error">'+esc(sweepError)+'</div>':'')+
  '<div class="panel section"><div class="form-grid">'+selectField('Independent variable',sweepVar,'sweepVar',availableVariables(config).map(v=>[v.id+'|'+v.key,v.label+' ['+v.unit+']']))+field('Lower bound',sweepLo,'sweepLo')+field('Upper bound',sweepHi,'sweepHi')+field('Number of samples',sweepPoints,'sweepPoints')+selectField('Dependent metric',sweepMetric,'sweepMetric',Object.entries(metricDefs).map(([k,[l,u]])=>[k,l+' ('+u+')']))+'</div><div class="opt-action">'+btn(busy?'Evaluating…':'▶ Run sensitivity sweep','sweep','primary')+'<span class="hint">Uses constraints configured in Optimization. Each point solves the model.</span></div><div id="sweep-progress"></div></div>'+
  (rows?'<div class="panel section"><div class="section-head"><div><h2>'+esc(metricDefs[sweepMetric][0])+' vs. '+esc(sv.label)+'</h2><p>'+rows.filter(r=>r.feasible).length+' feasible · '+rows.filter(r=>!r.ok).length+' failed solves of '+rows.length+'</p></div>'+btn('Export CSV','csvsweep')+'</div>'+chart(rows,sweepMetric,metricDefs[sweepMetric][0],sv.label+' ('+sv.unit+')')+'<div class="legend"><span><i style="background:#0b8c89"></i>Feasible</span><span><i style="background:#d08d44"></i>Constraint violated</span><span>Missing point = failed simulation</span></div>'+table(['Independent variable','Metric value','Feasibility'],rows.map(r=>[num(r.x,4),r.ok?metricFormat(sweepMetric,r.metrics[sweepMetric]):'—',r.feasible?'<span class="pass">Feasible</span>':r.ok?'<span class="fail">Constraint violated</span>':'<span class="fail">'+esc(r.error)+'</span>']))+'</div>':'');
}
const assumptions='<p class="hint">Steady-state, single liquid phase; additive component volumes, constant densities and sensible heat capacities. Reference temperature 25 °C. No vapor-liquid equilibrium, rigorous thermodynamics, dynamic control, pressure-dependent kinetics, phase changes, multiphase hydraulics or detailed equipment sizing. All economic and emissions estimates are illustrative. Not certified industrial design or equipment-control software.</p>';
function renderGuide(){
  const steps=[
    ['Build','Choose an example or start a new process.','Continuous Manufacturing is already loaded. Switch examples using the dropdown. For a custom process, select New blank process and add equipment.'],
    ['Connect & edit','Arrange equipment and specify operating conditions.','Drag equipment to move it. Click a filled outlet port, then a hollow inlet port to connect a stream. Click a unit to change its properties; open Advanced Settings for additional inputs. Scroll to zoom, use Pan to move the view, or Fit to see the entire process.'],
    ['Simulate','Run the process model and review performance.','Click Run simulation. The results show production or throughput, product yield where relevant, utility energy demand, and annual operating cost. Expand the detailed sections to inspect streams, balances, and cost assumptions.'],
    ['Optimize','Compare operating conditions and decide what to change.','Choose an objective and the operating variables, then click Run optimization. Example bounds and constraints are prefilled; adjust them in Advanced Settings if needed. Review the original and optimized conditions and tradeoffs. Apply optimized conditions to update the process, or restore the original.']
  ];
  return '<section class="guide-intro"><div class="eyebrow">Quick start guide</div><h1>How to use ProcessIQ</h1><p>From a process flowsheet to a simulated and optimized operating point in four simple steps.</p></section><ol class="guide-steps">'+steps.map(([label,title,desc],i)=>'<li class="guide-step"><span class="guide-number">'+String(i+1).padStart(2,'0')+'</span><div class="guide-step-copy"><div class="guide-label">'+esc(label)+'</div><h2>'+esc(title)+'</h2><p>'+esc(desc)+'</p></div></li>').join('')+'</ol><section class="guide-extra"><h2>Optional tools</h2><p>Use Advanced analysis to sweep a variable, or the Project menu to save, import, export, reset, and view engineering documentation.</p></section><section class="guide-purpose"><div><div class="eyebrow">Why ProcessIQ?</div><h2>Purpose of the website</h2><p>ProcessIQ helps chemical engineers explore how changes in operating conditions affect a process before implementing them. It models steady-state material and energy balances and equipment behavior, then compares production, operating cost, energy use, and environmental tradeoffs to identify promising operating conditions.</p><p class="guide-caution">Designed for learning and preliminary engineering analysis. The models and prices are simplified and illustrative; results are not certified industrial design or operating recommendations.</p></div>'+btn('Start building →','gobuild','primary')+'</section>';
}

function renderDocs(){
  return header('Model documentation','Transparent equations and assumptions for preliminary process analysis.')+'<div class="alert">Engineering prototype for educational and preliminary investigation. Verify against property data, equipment curves, safety constraints, detailed simulation and qualified engineering review before real-world decisions.</div><div class="doc-grid">'+[
  ['Material stream','Flow is entered in kg/h. Component molar flow is mass flow divided by molecular weight. Additive liquid volumes set mixture density; mass-weighted heat capacities set sensible heat flow.','Q = Σ(mᵢ/ρᵢ); H = Σ(mᵢCpᵢ)(T−25)/3600'],
  ['Mixer, split & separator','Mixer conserves component mass and sensible energy, with outlet pressure equal to the lowest nonzero inlet pressure. Splitter applies the same fraction to each component; a component recovery separator applies user-defined individual fractions.','mᵢ,out = fᵢ mᵢ,in ; reject = (1−fᵢ)mᵢ,in'],
  ['Pumping & piping','Pump power uses liquid volumetric flow, pressure rise and efficiency; mechanical power is accounted separately from sensible thermal energy. Pipe losses use Swamee–Jain turbulent correlation, 64/Re for laminar flow, interpolation for transition, minor losses and elevation.','Pshaft = Q ΔP/η ; ΔP = ρv²(fL/D + K)/2 + ρgΔz'],
  ['Heat exchanger','Countercurrent effectiveness–NTU model for single-phase sensible heat transfer. U is supplied; both capacity rates derive from stream flows. The exchanger carries no external utility duty and has zero specified pressure loss.','NTU = UA/Cmin ; ε = (1−e^(−NTU(1−Cr)))/(1−Cr e^(−NTU(1−Cr)))'],
  ['First-order CSTR','Isothermal, parallel first-order reactions with a shared reactant. Feed volumetric flow sets residence time, with constant property approximation; one mole reactant consumed per extent. Mass-balanced stoichiometry is required. Heat of reaction is at the reference state.','k(T)=kref exp[−Ea/R(1/T−1/Tref)] ; X=kΣτ/(1+kΣτ)'],
  ['Recycle and solver','Topologically sort after cutting outgoing recycle edges. Iterate tear composition, sensible enthalpy and pressure using damped substitution until relative residual is below tolerance. A missing input, unsupported cycle or failed solve is never reported as valid.','xₙ₊₁ = (1−α)xₙ + αF(xₙ)'],
  ['Optimization & sensitivity','Bounded grid samples followed by coordinate refinement around the best feasible result. Constraints evaluate calculated process metrics, not arbitrary scores. Failed and infeasible models are rejected. Sensitivity repeatedly solves an evenly spaced sweep.','best feasible = arg max/min f(x) over evaluated candidates'],
  ['Economics & sustainability','Annual contribution = modeled saleable revenue − feed costs − purchased utility costs − waste disposal. Utility-related CO₂e = utility demand × editable emission factors × annual hours. Thermal duties and electrical demands are summed by magnitude, not primary energy.','Margin = Hyr (Σ sales − Σ feed − utility − disposal)']
  ].map(([title,desc,formula])=>'<div class="panel section"><div class="eyebrow">Engineering model</div><h2>'+esc(title)+'</h2><p>'+esc(desc)+'</p><span class="formula">'+esc(formula)+'</span></div>').join('')+'</div><div class="panel section" style="margin-top:14px"><h2>Using the application</h2><ol><li>Load a built-in process or create a blank flowsheet; drag equipment onto the grid.</li><li>Connect every outlet to an inlet. Mixers may accept multiple streams; recycle elements break feedback cycles.</li><li>Edit equipment, component properties and assumptions. Run the simulation and review residuals.</li><li>Configure variables and constraints in Optimization; compare and apply a feasible candidate.</li><li>Use Sensitivity for model-derived tradeoff curves; export CSV or JSON and print results.</li></ol>'+assumptions+'</div>';
}
function setDeep(obj,path,val){for(let i=0;i<path.length-1;i++)obj=obj[path[i]];obj[path.at(-1)]=val;}
function changeBinding(el){
  if(busy)return;
  const bind=el.dataset.bind;if(!bind)return;let p=bind.split('.'),value=el.type==='number'?Number(el.value):el.value;
  if(el.type==='number'&&(!el.value||!Number.isFinite(value))){toast('Enter a finite number.');render();return;}
  if(p[0]==='objective'){objective=value;optResult=null;optError='';render();return;}
  if(p[0]==='var'){let i=Number(p[1]);variableRows[i][p[2]]=value;if(p[2]==='key'){const v=variableFrom(value);variableRows[i].lower=Math.max(v.min,Math.min(v.value*.8,v.value-1));variableRows[i].upper=Math.min(v.max,Math.max(v.value*1.2,v.value+1));}optResult=null;optError='';render();return;}
  if(p[0]==='constraint'){constraints[Number(p[1])][p[2]]=value;optResult=null;sensitivity=null;optError='';sweepError='';render();return;}
  if(bind==='sweepVar'){sweepVar=value;const v=variableFrom(value);sweepLo=Math.max(v.min,Math.min(v.value*.8,v.value-1));sweepHi=Math.min(v.max,Math.max(v.value*1.2,v.value+1));sensitivity=null;render();return;}
  if(bind==='sweepLo'){sweepLo=value;sensitivity=null;render();return;}if(bind==='sweepHi'){sweepHi=value;sensitivity=null;render();return;}if(bind==='sweepPoints'){sweepPoints=value;sensitivity=null;render();return;}if(bind==='sweepMetric'){sweepMetric=value;render();return;}
  remember();const n=config.nodes.find(x=>x.id===selected?.id);
  if(bind==='name'&&n)n.name=String(value).slice(0,50)||n.id;
  else if(p[0]==='node'&&n){if(p[1]==='reactant')value=Number(value);setDeep(n.p,p.slice(1),value);}
  else if(p[0]==='solver')setDeep(config.solver,p.slice(1),value);
  else if(p[0]==='econ'){if(['productIndex','reactantIndex'].includes(p[1]))value=Number(value);setDeep(config.economics,p.slice(1),value);}
  else if(p[0]==='comp')setDeep(config.components,p.slice(1),value);
  latest=null;stale=true;optResult=null;sensitivity=null;optError='';sweepError='';render();
}
function download(name,body,type='text/csv'){const a=document.createElement('a'),url=URL.createObjectURL(new Blob([body],{type}));a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1500);}
function csv(rows){return rows.map(r=>r.map(v=>'"'+String(v??'').replaceAll('"','""')+'"').join(',')).join('\n');}
function exportStreams(){if(!latest?.ok)return toast('Run a converged simulation first.');const r=latest.result;download('processiq-streams.csv',csv([['stream','from','to','mass kg/h','kmol/h','T C','P kPa abs','density kg/m3','Cp kJ/kg/K','sensible H kW',...config.components.map(c=>c.name+' kg/h')],...config.edges.map(e=>{const s=r.streams[e.id];return [e.id,e.from,e.to,s.mass,s.molar,s.T,s.P,s.density,s.cp,s.H,...s.m];})]));}
function exportEquipment(){if(!latest?.ok)return toast('Run a converged simulation first.');download('processiq-equipment.csv',csv([['equipment','type','heat kW','power kW','reaction heat kW','mass residual kg/h','energy residual kW','equipment metrics'],...config.nodes.map(n=>{const r=latest.result.equipment[n.id];return [n.name,n.type,r.heat,r.power,r.reactionHeat,r.massResidual,r.energyResidual,JSON.stringify(r.metrics)];})]));}
function exportOpt(){const o=optResult;if(!o?.best)return toast('Run a successful optimization first.');download('processiq-optimization.csv',csv([['measure','unit','original','optimized','change'],...Object.keys(metricDefs).map(k=>[metricDefs[k][0],metricDefs[k][1],o.base.metrics?.[k],o.best.assessment.metrics[k],o.base.metrics?o.best.assessment.metrics[k]-o.base.metrics[k]:null]),...o.variables.map((v,i)=>[v.label,v.unit,o.baseConfig.nodes.find(n=>n.id===v.id).p[v.key],o.best.values[i],o.best.values[i]-o.baseConfig.nodes.find(n=>n.id===v.id).p[v.key]]),...o.best.assessment.checks.map(c=>['Constraint: '+metricDefs[c.metric][0],c.op,c.limit,c.value,c.pass]) ]));}
function exportSweep(){if(!sensitivity)return;download('processiq-sensitivity.csv',csv([['independent variable: '+sensitivity.variable.label,'converged','feasible','error',...Object.keys(metricDefs)],...sensitivity.rows.map(r=>[r.x,r.ok,r.feasible,r.error,...Object.keys(metricDefs).map(k=>r.metrics?.[k])])]));}
function loadLocal(){try{const raw=localStorage.getItem('processiq-flowsheet-v1');if(!raw)return toast('No saved flowsheet in this browser.');loadJSON(raw);}catch(e){toast('Could not load local file: '+e.message);}}
function loadJSON(raw){
  const data=JSON.parse(raw),c=data.config??data;
  if(!c||!Array.isArray(c.nodes)||!Array.isArray(c.edges)||!Array.isArray(c.components)||c.nodes.length>100||c.edges.length>250||c.components.length<1||c.components.length>12||!c.economics||!c.solver)throw Error('Invalid ProcessIQ configuration');
  for(const n of c.nodes)if(!definitions[n.type]||typeof n.id!=='string'||typeof n.name!=='string'||!n.p||!Number.isFinite(n.x)||!Number.isFinite(n.y))throw Error('Invalid equipment record');
  if(c.nodes.some(n=>n.type==='reactor'&&!Array.isArray(n.p.reactions))||c.nodes.some(n=>n.type==='feed'&&!Array.isArray(n.p.fractions))||c.nodes.some(n=>n.type==='separator'&&!Array.isArray(n.p.recoveries)))throw Error('Invalid equipment parameters');
  if(c.components.some(x=>!x||typeof x.name!=='string')||!Array.isArray(c.economics.rawPrices)||!Array.isArray(c.economics.productPrices))throw Error('Invalid component data');
  currentExample=examples[data.example]?data.example:'custom';view='builder';setConfig(c);fit();render();toast('Configuration loaded.');
}
async function perform(action){
  if(busy&&action!=='print'){toast('Please wait for the numerical search to finish.');return;}
  switch(action){
    case 'simulate':goTo('results',true);break;
    case 'goopt':goTo('optimization');break;
    case 'gobuild':goTo('builder');break;
    case 'closeprops':selected=null;connectedFrom=null;renderProperties();renderCanvas();break;
    case 'docs':goTo('docs');break;
    case 'reset':if(currentExample==='custom'){toast('Choose an example to reset.');return;}view='builder';setConfig(examples[currentExample]());fit();render();break;
    case 'blank':{view='builder';currentExample='custom';const c=manufacturing();c.name='Untitled process';c.nodes=[];c.edges=[];setConfig(c);fit();render();break;}
    case 'undo':{const c=undo.pop();if(!c)return toast('No previous change.');config=c;selected=null;connectedFrom=null;latest=null;optResult=null;sensitivity=null;stale=true;render();break;}
    case 'pan':panMode=!panMode;render();break;case 'zoomout':zoom(1.25);break;case 'zoomin':zoom(.8);break;case 'fit':fit();renderCanvas();break;
    case 'delete':{if(!selected)return;remember();if(selected.kind==='edge')config.edges=config.edges.filter(e=>e.id!==selected.id);else {config.nodes=config.nodes.filter(n=>n.id!==selected.id);config.edges=config.edges.filter(e=>e.from!==selected.id&&e.to!==selected.id);}selected=null;connectedFrom=null;optResult=null;sensitivity=null;changed();break;}
    case 'addreaction':{const n=config.nodes.find(n=>n.id===selected?.id);if(!n||n.type!=='reactor')return;remember();const a=n.p.reactant,b=(a+1)%config.components.length;let nu=config.components.map(()=>0);nu[a]=-1;if(a!==b)nu[b]=config.components[a].mw/config.components[b].mw;n.p.reactions.push({name:'Reaction '+(n.p.reactions.length+1),nu,kRef:1,E:30,Tref:75,dH:0});changed();break;}
    case 'addcomponent':{if(config.components.length>=12)return toast('Maximum 12 components.');remember();config.components.push({name:'Component '+(config.components.length+1),mw:100,cp:2.5,density:1000});config.economics.rawPrices.push(0);config.economics.productPrices.push(0);config.nodes.forEach(n=>{if(n.type==='feed')n.p.fractions.push(0);if(n.type==='separator')n.p.recoveries.push(0);if(n.type==='reactor')n.p.reactions.forEach(r=>r.nu.push(0));});changed();render();break;}
    case 'addvar':{if(variableRows.length>=4)return toast('Choose no more than four variables.');const v=availableVariables(config).find(v=>!variableRows.some(r=>r.key===v.id+'|'+v.key));if(!v)return toast('No more supported variables.');variableRows.push({key:v.id+'|'+v.key,lower:Math.max(v.min,Math.min(v.value*.8,v.value-1)),upper:Math.min(v.max,Math.max(v.value*1.2,v.value+1))});optResult=null;render();break;}
    case 'addcon':constraints.push({metric:'production',op:'min',limit:0});optResult=null;sensitivity=null;render();break;
    case 'optimize':{
      const variables=variableRows.map(r=>({...variableFrom(r.key),lower:r.lower,upper:r.upper})),baseConfig=copy(config);busy=true;optResult=null;optError='';render();$('opt-progress').innerHTML='<div class="progress"></div><p class="hint">Solving candidate flowsheets…</p>';
      try{optResult=await optimize(baseConfig,{objective,variables,constraints:copy(constraints)},p=>{if($('opt-progress'))$('opt-progress').innerHTML='<div class="progress"></div><p class="hint">'+p.count+' evaluated · '+p.feasible+' feasible'+(p.best==null?'':' · best '+esc(metricFormat(objective,p.best)))+'</p>';});optResult.baseConfig=baseConfig;originalConfig=baseConfig;toast(optResult.best?'Optimization complete.':'No feasible candidate found.');}catch(e){toast(e.message);optError=e.message;}
      busy=false;render();if(optResult?.best)$('opt-output').scrollIntoView({behavior:'smooth',block:'start'});break;}
    case 'applyopt':if(!optResult?.best)return;remember();config=copy(optResult.best.config);latest=assessment(config);stale=false;toast('Optimized conditions applied.');render();break;
    case 'restoreopt':if(!originalConfig)return toast('No original conditions to restore.');remember();config=copy(originalConfig);latest=assessment(config);stale=false;toast('Original conditions restored.');render();break;
    case 'sweep':{
      const v=variableFrom(sweepVar);if(!v)return toast('Choose a valid variable.');busy=true;sensitivity=null;sweepError='';render();$('sweep-progress').innerHTML='<div class="progress"></div>';
      try{const rows=await sweep(config,v,sweepLo,sweepHi,sweepPoints,copy(constraints),i=>{if($('sweep-progress'))$('sweep-progress').innerHTML='<div class="progress"></div><p class="hint">'+i+' samples evaluated</p>';});sensitivity={rows,variable:v};toast('Sensitivity sweep complete.');}catch(e){toast(e.message);sweepError=e.message;}busy=false;render();break;}
    case 'csvstreams':exportStreams();break;case 'csvequipment':exportEquipment();break;case 'csvopt':exportOpt();break;case 'csvsweep':exportSweep();break;
    case 'printresults':view='results';if(!latest)run(false);else render();{const ds=[...document.querySelectorAll('details[data-detail]')].filter(d=>d.dataset.detail.startsWith('sim-')&&!d.dataset.detail.includes('assumptions'));const was=ds.map(d=>d.open);ds.forEach(d=>d.open=true);window.print();ds.forEach((d,i)=>d.open=was[i]);}break;
    case 'print':window.print();break;
  }
}
$('guide-link').addEventListener('click',()=>goTo('guide'));
$('nav').addEventListener('click',e=>{const b=e.target.closest('[data-view]');if(!b)return;if(busy)return toast('Please wait for the numerical search to finish.');goTo(b.dataset.view,b.dataset.view==='results'&&!latest);});
$('main').addEventListener('click',e=>{const a=e.target.closest('[data-act]'),b=e.target.closest('[data-add]'),v=e.target.closest('[data-delvar]'),c=e.target.closest('[data-delcon]'),r=e.target.closest('[data-remove-reaction]');if(a)perform(a.dataset.act);else if(b&&!busy)addNode(b.dataset.add);else if(v&&!busy){variableRows.splice(Number(v.dataset.delvar),1);optResult=null;render();}else if(c&&!busy){constraints.splice(Number(c.dataset.delcon),1);optResult=null;sensitivity=null;render();}else if(r&&!busy){const n=config.nodes.find(n=>n.id===selected?.id);remember();n.p.reactions.splice(Number(r.dataset.removeReaction),1);changed();}});
$('main').addEventListener('change',e=>{if(e.target.dataset.variable){if(busy)return;const key=e.target.dataset.variable,v=variableFrom(key);if(e.target.checked){if(variableRows.length>=4){e.target.checked=false;return toast('Choose up to four variables.');}if(v&&!variableRows.some(r=>r.key===key))variableRows.push(defaultRange(v));}else variableRows=variableRows.filter(r=>r.key!==key);optResult=null;optError='';render();return;}if(e.target.id==='examples'){if(examples[e.target.value]){currentExample=e.target.value;viewBox={x:0,y:55,w:960,h:540};setConfig(examples[currentExample]());}else {perform('blank');}}else changeBinding(e.target);});
$('main').addEventListener('pointerdown',pointerDown);window.addEventListener('pointermove',pointerMove);window.addEventListener('pointerup',pointerUp);
// Normalize wheel units: fine trackpad events should zoom less than a mouse-wheel notch.
function wheelZoomFactor(delta,mode=0){const px=delta*(mode===1?16:mode===2?400:1);return Math.exp(Math.max(-120,Math.min(120,px))*.0006);}
$('main').addEventListener('wheel',e=>{if(e.target.closest('#flowsheet')&&e.deltaY!==0){e.preventDefault();zoom(wheelZoomFactor(e.deltaY,e.deltaMode));}},{passive:false});
$('main').addEventListener('dragstart',e=>{const b=e.target.closest('[data-add]');if(b)e.dataTransfer.setData('text/plain',b.dataset.add);});
$('main').addEventListener('dragover',e=>{if(e.target.closest('#flowsheet'))e.preventDefault();});
$('main').addEventListener('drop',e=>{if(e.target.closest('#flowsheet')){e.preventDefault();addNode(e.dataTransfer.getData('text/plain'),svgPoint(e));}});
document.addEventListener('keydown',e=>{if(e.key==='Escape'){connectedFrom=null;renderCanvas();}if(e.target.matches('input,select,textarea'))return;if(e.key==='Delete'||e.key==='Backspace'){if(view==='builder'&&selected){e.preventDefault();perform('delete');}}if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'&&view==='builder'){e.preventDefault();perform('undo');}});
$('project-menu').addEventListener('click',e=>{const b=e.target.closest('button'); if(!b)return;const action=b.dataset.menu;if(action){$('project-menu').open=false;perform(action);}});
$('save').addEventListener('click',()=>{try{localStorage.setItem('processiq-flowsheet-v1',JSON.stringify({version:1,example:currentExample,config}));toast('Flowsheet saved in this browser.');}catch(e){toast('Local storage unavailable. Export JSON instead.');}});
$('export').addEventListener('click',()=>download('processiq-flowsheet.json',JSON.stringify({version:1,example:currentExample,config},null,2),'application/json'));
$('import').addEventListener('click',()=>{if(busy)return;$('file').click();});
$('file').addEventListener('change',async e=>{const f=e.target.files[0];if(f){try{if(f.size>2e6)throw Error('File is too large');loadJSON(await f.text());}catch(err){toast('Import failed: '+err.message);}}e.target.value='';});
// Expose explicit local load without relying on an implicit autosave.
$('load').addEventListener('click',loadLocal);
$('project-menu').querySelectorAll('button').forEach(b=>b.addEventListener('click',()=>{$('project-menu').open=false;}));
document.addEventListener('click',e=>{if(!$('project-menu').contains(e.target))$('project-menu').open=false;});
resetAnalysis();run(false);
