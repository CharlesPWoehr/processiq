import {definitions,defaultComponents,copy} from './models.js';
import {defaultEconomics} from './economics.js';
export const makeNode=(id,type,name,x,y,p={})=>({id,type,name,x,y,p:{...copy(definitions[type].defaults),...p}});
export const connect=(id,from,to,out='out',input='in')=>({id,from,to,out,in:input});
const base=(name,nodes,edges,economics={})=>({name,components:copy(defaultComponents),nodes,edges,economics:{...copy(defaultEconomics),...economics},solver:{tolerance:1e-7,maxIterations:300,relax:.75}});
export function manufacturing(){
  return base('Continuous manufacturing',[
    makeNode('F','feed','Fresh feed',90,230),makeNode('M','mixer','Mixer',245,230),makeNode('H','heater','Preheater',400,230,{T:65}),
    makeNode('R','reactor','CSTR',555,230,{T:80,volume:2}),makeNode('S','separator','Separator',710,230),makeNode('P','product','Product',865,230),
    makeNode('SP','splitter','Recycle split',710,410,{fraction:.72}),makeNode('REC','recycle','Recycle',245,410),makeNode('W','purge','Purge',865,410)
  ],[connect('S1','F','M'),connect('S2','M','H'),connect('S3','H','R'),connect('S4','R','S'),connect('S5','S','P'),connect('S6','S','SP','reject'),connect('S7','SP','REC'),connect('S8','REC','M'),connect('S9','SP','W','branch')]);
}
export function pumping(){
  return base('Pumping and piping',[
    makeNode('F','feed','Liquid supply',130,260,{flow:36000,T:25,P:101.325,fractions:[0,1,0,0]}),
    makeNode('PU','pump','Transfer pump',360,260,{P:400,eff:.8}),
    makeNode('PI','pipe','Transfer line',590,260,{length:250,diameter:.1,K:8,elevation:8}),
    makeNode('P','product','Delivery',820,260)
  ],[connect('S1','F','PU'),connect('S2','PU','PI'),connect('S3','PI','P')],{rawPrices:[0,0,0,0],productPrices:[0,0,0,0]});
}
export function recovery(){
  return base('Industrial heat recovery',[
    makeNode('HF','feed','Hot process feed',100,135,{flow:3000,T:150,P:300,fractions:[0,1,0,0]}),
    makeNode('CF','feed','Cold process feed',100,375,{flow:2500,T:25,P:300,fractions:[0,1,0,0]}),
    makeNode('HX','exchanger','Heat recovery',350,250,{U:.3,area:10}),
    makeNode('C','heater','Final cooler',600,135,{T:55}),makeNode('H','heater','Final heater',600,375,{T:110}),
    makeNode('HP','product','Cooled product',825,135),makeNode('CP','product','Heated product',825,375)
  ],[connect('S1','HF','HX','out','hot'),connect('S2','CF','HX','out','cold'),connect('S3','HX','C','hot'),connect('S4','HX','H','cold'),connect('S5','C','HP'),connect('S6','H','CP')],{rawPrices:[0,0,0,0],productPrices:[0,0,0,0]});
}
export const examples={manufacturing,pumping,recovery};
