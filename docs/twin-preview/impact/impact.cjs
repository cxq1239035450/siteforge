const {mint,blue,amber,red,purple,cyan,ink,soft,dim,line,tones,roles,repeat,at,rect,text,path,dot,icon,hit}=require('./shared.cjs');
const {defs,card,header}=require('./shell.cjs');
const {colors,names,units,previous,current,titles,headings,starts,labels,guides,periods,signed,insight}=require('./data.cjs');
const {waterfall,decomposition,breakdown}=require('./drivers.cjs');
const charts=[waterfall,require('./timeline.cjs'),require('./pages.cjs'),decomposition,breakdown];
const jumps=[[3,0,0],[1,0,1],[4,2,3],[3,1,0],[1,1,0],[1,2,2]];
const defaults=[[0,0,0],[1,0,2],[0,0,0],[0,0,0],[2,2,2]];
/** 选择指标后自动定位到当前视图内最值得查看的分项。 */
function choose(n,m){return defaults[n][m]}
/** 作为对比和整屏共用的内容视图，保持三种指标均可直接访问。 */
function center(n,m,p,zoom=false){
  const info=insight(n,m,p),c=colors[m],tag=[blue,amber,cyan,mint,purple][n];
  return rect(0,0,888,520,'url(#bgGlow)',line,11)+
    icon(['chart-column','activity','panels-top-left','radar','route'][n],18,21,c,24)+
    text(54,41,headings[n],20,ink,650)+
    repeat(3,i=>hit('metric',i,'分析'+names[i],at(346+i*138,14,
      rect(0,0,128,39,i===m?colors[i]:'#142d41',i===m?colors[i]:line,6)+
      text(64,26,names[i]+'  '+signed(current[i]-previous[i]),16,i===m?'#081521':soft,600,'middle'))))+
    hit('action','zoom','放大或还原分析区',rect(767,14,105,39,'#142d41',line,6)+
      icon('maximize-2',781,25,mint,17)+text(808,40,zoom?'还原':'放大',15,mint,500))+
    path('M18 66H870')+at(0,71,charts[n](m,p))+
    at(0,534,rect(0,0,888,241,'#0f2436',line,11)+
      rect(21,18,94,31,tag,'none',6,'fill-opacity=".13"')+text(68,39,labels[n],15,tag,600,'middle')+
      text(131,42,info.title,20,ink,650)+
      hit('action','detail','查看明细',rect(730,15,138,37,'#18384c',line,6)+text(750,40,'查看明细',16,mint,550)+icon('chevron-right',841,26,mint,16))+
      text(22,80,info.why,16,soft,450)+
      rect(20,96,848,78,'#0b1d2c','none',7)+
      info.values.map(([label,num],i)=>at(39+i*212,96,
        (i?path('M-19 15V63'):'')+text(0,26,label,14,dim,500)+text(0,59,num,21,i===([1,2].includes(n)?m+1:3)?c:ink,600))).join('')+
      icon('search',22,198,amber,18)+text(50,213,'建议核查',15,amber,600)+text(132,213,info.how,15,ink)+
      hit('action','verify','打开验证清单',rect(702,187,166,40,mint,'none',7)+text(785,213,'查看验证清单  →',15,'#09222d',650,'middle')))
}
/** 用相同统计窗口保持六项业务卡和中部分析一致。 */
function board(n,m=starts[n][0],p=starts[n][1],opts={}){
  const {paused=false,zoom=false}=opts,active=insight(n,m,p).owner;
  const crop=zoom?'348 190 904 791':'0 0 1600 996';
  return `<svg xmlns="http://www.w3.org/2000/svg" class="${paused?'paused':''}" viewBox="${crop}" font-family="Segoe UI, Microsoft YaHei, PingFang SC, sans-serif" aria-label="${headings[n]}">`+
    defs()+'<style>.chosen{animation:breathe 2.5s ease-in-out infinite}</style>'+
    rect(0,0,1600,996,'#081521','none',0)+(zoom?'':header(paused,periods)+
    text(492,43,'12 月 1–30 日    对比    11 月 1–30 日     /     UTC',16,soft,500)+
    hit('action','about','统计口径',rect(966,18,125,34,'#132a3d',line,7)+text(1029,41,'统计口径',15,soft,500,'middle'))+
    repeat(6,i=>card(i,active)))+at(356,198,center(n,m,p,zoom))+'</svg>'
}
module.exports={board,center,choose,jumps};
