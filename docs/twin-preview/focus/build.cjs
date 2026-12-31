const fs=require('node:fs');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const assert=require('node:assert/strict');
const read=name=>fs.readFileSync(path.resolve(__dirname,name),'utf8');
const lucide=path.resolve(__dirname,'../../../apps/platform/node_modules/lucide-react');
const modules=['shared','site','factory','globe','flows','scan','shell','board'];
/** 从后台现有的 Lucide 依赖中提取预览所需图标。 */
async function iconData(){
  const names='chart-column palette scan-search git-fork file-text refresh-cw panels-top-left factory globe route radar mouse-pointer-2 box network badge-check search sparkles arrow-up-right timer circle-check pause play maximize-2 chevron-right send'.split(' ');
  const data={};
  for(const name of names){
    const mod=await import(pathToFileURL(path.join(lucide,'dist/esm/icons/'+name+'.mjs')));
    data[name]=mod.__iconData.node.map(([tag,attrs])=>'<'+tag+' '+Object.entries(attrs).filter(([k])=>k!=='key').map(([k,v])=>k+'="'+v+'"').join(' ')+'/>').join('');
  }
  return data;
}
/** 将静态 SVG 生成器打包到本地预览，不用外部服务。 */
async function generate(){
  const data=await iconData();
  const bundle='const icons='+JSON.stringify(data)+';\nconst archive={};\n'+modules.map(key=>
    'archive["./'+key+'.cjs"]=((module,require)=>{\n'+read(key+'.cjs')+'\nreturn module.exports})({},name=>archive[name]);\n'
  ).join('')+'const {board,titles,headlines,initial}=archive["./board.cjs"];const {roles,tones}=archive["./shared.cjs"];';
  const {board,roles,headlines,initial,archive}=new Function(bundle+';return {board,roles,headlines,initial,archive}')();
  const html=read('preview.html').replace('/* SCENES */',()=>bundle).replace('<!-- LICENSE -->',()=>'<!-- '+read(path.join(lucide,'LICENSE'))+' -->');
  new Function(html.split('<script>')[1].split('</script>')[0]);
  fs.writeFileSync(path.join(__dirname,'index.html'),html);
  const nm=path.resolve(__dirname,'../../../node_modules/.pnpm');
  const sharp=require(path.join(nm,fs.readdirSync(nm).find(n=>n.startsWith('sharp@')),'node_modules/sharp'));
  const {rect,text,at}=archive['./shared.cjs'];
  let comparison=rect(0,0,1856,2296,'#050f19','none',0);
  for(let i=0;i<5;i++){
    for(let j=0;j<6;j++){
      const variant=board(i,j);
      assert(!variant.includes('undefined')&&!variant.includes('NaN'));
      assert(variant.includes(roles[j].title));
      for(let k=0;k<6;k++) assert(variant.includes('data-node="'+k+'"'));
      assert(board(i,j,{zoom:true,orders:[j]}).includes('派单回执'));
    }
    const svg=board(i).replace('<svg ','<svg width="1600" height="996" ');
    const file=path.join(__dirname,String(i+11));
    await sharp(Buffer.from(svg)).png().toFile(file+'.png');
    const x=i===0?24:24+(i-1)%2*912;
    const y=i===0?18:1218+Math.floor((i-1)/2)*538;
    const art=i===0?svg.replace('width="1600" height="996"','y="56" width="1808" height="1125"'):
      at(8,62,archive['./'+modules[i+1]+'.cjs'](initial[i]));
    comparison+=at(x,y,rect(0,0,i===0?1808:896,i===0?1181:520,'#091b2b','#294356',12)+
      text(24,39,11+i,23,'#58ebc9',650)+text(78,39,headlines[i],23,'#f3f8ff',600)+art);
    console.log(i+11,svg.length);
  }
  const poster='<svg xmlns="http://www.w3.org/2000/svg" width="1856" height="2296" font-family="Segoe UI, Microsoft YaHei, sans-serif">'+comparison+'</svg>';
  await sharp(Buffer.from(poster)).png().toFile(path.join(__dirname,'compare.png'));
}
generate().catch(err=>{console.error(err);process.exitCode=1})

