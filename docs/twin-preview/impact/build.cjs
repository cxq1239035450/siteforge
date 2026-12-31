const fs=require('node:fs');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const assert=require('node:assert/strict');
const read=name=>fs.readFileSync(path.resolve(__dirname,name),'utf8');
const lucide=path.resolve(__dirname,'../../../apps/platform/node_modules/lucide-react');
const modules=['../focus/shared','shared','../focus/shell','data','timeline','pages','drivers','impact'];
/** 从后台现有的 Lucide 依赖中提取预览所需图标。 */
async function iconData(){
  const names='activity chart-column palette scan-search git-fork file-text refresh-cw panels-top-left factory globe route radar mouse-pointer-2 box network badge-check search sparkles arrow-up-right timer circle-check pause play maximize-2 chevron-right send'.split(' ');
  const data={};
  for(const name of names){
    const mod=await import(pathToFileURL(path.join(lucide,'dist/esm/icons/'+name+'.mjs')));
    data[name]=mod.__iconData.node.map(([tag,attrs])=>'<'+tag+' '+Object.entries(attrs).filter(([k])=>k!=='key').map(([k,v])=>k+'="'+v+'"').join(' ')+'/>').join('');
  }
  return data;
}

/** 生成可离线切换的指标分析稿并校验各图数据。 */
async function generate(){
  const data=await iconData();
  const bundle='const icons='+JSON.stringify(data)+';\nconst archive={};\n'+modules.map(key=>
    'archive["'+(key.startsWith('../')?key:'./'+key)+'.cjs"]=((module,require)=>{\n'+read(key+'.cjs')+'\nreturn module.exports})({},name=>archive[name]);\n'
    +(key==='../focus/shell'?'archive["./shell.cjs"]=archive["../focus/shell.cjs"];\n':'')
  ).join('')+'const {board,center,choose,jumps}=archive["./impact.cjs"];const {roles,tones}=archive["./shared.cjs"];const {starts,titles,headings,names,units,labels,guides,insight}=archive["./data.cjs"];';
  const {board,center,archive,starts,titles}=new Function(bundle+';return {board,center,archive,starts,titles}')();
  const html=read('preview.html').replace('/* SCENES */',()=>bundle).replace('<!-- LICENSE -->',()=>'<!-- '+read(path.join(lucide,'LICENSE'))+' -->');
  new Function(html.split('<script>')[1].split('</script>')[0]);
  const {sources,pages,periods,parts,errors,previous,current,insight}=archive['./data.cjs'];
  for(let m=0;m<3;m++){
    assert.equal(periods[m].reduce((a,b)=>a+b),current[m]);
    for(const j of [1,2]){
      const total=j===1?previous[m]:current[m];
      assert.equal(sources[m].reduce((s,r)=>s+r[j],0),total);
      assert.equal(pages.reduce((s,r)=>s+r[j][m],0),total);
      if(m)assert.equal(errors[m].reduce((s,r)=>s+r[j],0),total);
      else assert.equal(errors[m][0][j],total);
    }
    assert(Math.abs(parts(m).reduce((s,x)=>s+x[4],0)-current[m]+previous[m])<.001);
  }
  const nm=path.resolve(__dirname,'../../../node_modules/.pnpm');
  const sharp=require(path.join(nm,fs.readdirSync(nm).find(n=>n.startsWith('sharp@')),'node_modules/sharp'));
  const {rect,text,at}=archive['./shared.cjs'];
  let comparisons=rect(0,0,1840,2848,'#050f19','none',0);
  let checks=0;
  for(let i=0;i<5;i++){
    for(let m=0;m<3;m++){
      const count=[sources[m].length,3,5,2,4][i];
      for(let p=0;p<count;p++){
        const variant=board(i,m,p);
        assert(!variant.includes('undefined')&&!variant.includes('NaN'),[i,m,p,variant.match(/.{0,60}(?:undefined|NaN).{0,70}/g)].join(' '));
        assert(variant.includes(insight(i,m,p).title));
        for(let k=0;k<6;k++)assert(variant.includes('data-node="'+k+'"'));
        checks++;
      }
    }
    const svg=board(i).replace('<svg ','<svg width="1600" height="996" ');
    const file=path.join(__dirname,String(i+16));
    await sharp(Buffer.from(svg)).png().toFile(file+'.png');
    const x=i===0?24:24+(i-1)%2*904;
    const y=i===0?14:1199+Math.floor((i-1)/2)*820;
    const art=i===0?svg.replace('width="1600" height="996"','y="55" width="1792" height="1115"'):at(0,38,center(i,...starts[i]));
    comparisons+=at(x,y,text(12,28,(16+i)+'    '+titles[i],22,'#58ebc9',650)+art);
  }
  const poster='<svg xmlns="http://www.w3.org/2000/svg" width="1840" height="2848" font-family="Segoe UI, Microsoft YaHei, sans-serif">'+comparisons+'</svg>';
  await sharp(Buffer.from(poster)).png().toFile(path.join(__dirname,'compare.png'));
  fs.writeFileSync(path.join(__dirname,'index.html'),html);
  console.log(checks+' states, 3 comparisons, 5 renders OK');
}
generate().catch(err=>{console.error(err);process.exitCode=1})


