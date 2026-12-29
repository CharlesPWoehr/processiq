import fs from 'node:fs';
const files=['models.js','solver.js','economics.js','examples.js','optimize.js','app.js'];
const code=files.map(f=>fs.readFileSync(f,'utf8').replace(/^import .*;\s*$/gm,'').replace(/^export /gm,'')).join('\n\n');
const html=fs.readFileSync('template.html','utf8').replace('/* CSS */',()=>fs.readFileSync('fonts.css','utf8')+'\n'+fs.readFileSync('style.css','utf8')).replace('/* JS */',()=>code.replace(/<\/script/gi,'<\\/script'));
fs.writeFileSync('index.html',html);
