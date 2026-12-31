const {mint,blue,amber,red,purple,cyan,ink,soft,dim,line,tones,roles,repeat,at,rect,text,path,dot,icon,hit}=require('./shared.cjs');
const scenes=[require('./site.cjs'),require('./factory.cjs'),require('./globe.cjs'),require('./flows.cjs'),require('./scan.cjs')];
const titles=['官网现场','运营园区','全球触达','询盘流向','页面扫描'];
const headlines=['官网区块与问题定位','AI 运营园区','全球访问与落地页','询盘来源与销售进度','全站页面巡检'];
const tips=['选择热点，定位页面任务','选择设施，查看岗位任务','近 30 天  /  选择落地页','近 30 天  /  流带越宽，询盘越多','每格代表 1 页  /  按栏目分区'];
const badges=['panels-top-left','factory','globe','route','radar'];
const initial=[2,1,0,0,3];
const {defs,card,header}=require('./shell.cjs');
/** 让所有视图共享相同的证据入口和待办队列。 */
function tasks(active,orders){
  const m=roles[active], c=tones[active],queued=orders.includes(active);
  const others=[2,0,3,4,1,5].filter(i=>i!==active).slice(0,3);
  return at(356,739,rect(0,0,472,234,'#0e2233',line,10)+
    dot(25,28,4,c)+text(38,34,m.agent,15,c,550)+text(450,34,queued?'已模拟派单':m.tag,14,c,550,'end')+
    text(20,76,m.title,22,ink,650)+text(20,110,m.why,16,soft)+text(20,139,m.action,16,soft)+
    hit('action','detail','查看详情',rect(20,169,130,43,'#172f43','#39586d',7)+text(85,197,'查看详情',16,ink,550,'middle'))+
    hit('action','assign','AI 派单',rect(164,169,151,43,mint,'none',7)+icon(queued?'circle-check':'send',185,181,'#092d2a',20)+text(216,197,queued?'派单回执':'AI 派单',16,'#092d2a',650))+
    at(486,0,rect(0,0,402,234,'#0e2233',line,10)+text(20,36,'待办队列',18,ink,650)+
      hit('action','queue','全部任务',rect(282,10,107,38,'#122c3e')+text(302,35,'全部 6 项',15,mint,500)+icon('chevron-right',366,22,mint,16))+
      others.map((id,j)=>at(0,57+j*56,hit('node',id,roles[id].work,
        rect(12,0,378,55,'#0e2233')+path('M19 0H383')+
        text(20,34,orders.includes(id)?'已派单':roles[id].tag,14,tones[id],600)+text(92,34,roles[id].work,16,ink,500)+icon('chevron-right',365,20,dim,17)))).join('')))
}
/** 生成一屏内容，放大时只展示中间工作区。 */
function board(n,active=initial[n],opts={}){
  const {paused=false,zoom=false,orders=[],product=-1,problems=false}=opts;
  const art=scenes[n](active,n===3?product:problems).replace(/<g data-node="(\d)">/g,(_,id)=>'<g role="button" tabindex="0" aria-label="'+roles[id].name+'" data-node="'+id+'">');
  const crop=zoom?'348 190 904 791':'0 0 1600 996';
  return `<svg xmlns="http://www.w3.org/2000/svg" class="${paused?'paused':''}" viewBox="${crop}" font-family="Segoe UI, Microsoft YaHei, PingFang SC, sans-serif" aria-label="${headlines[n]}">`+
    defs()+rect(0,0,1600,996,'#081521','none',0)+(zoom?'':header(paused)+repeat(6,i=>card(i,active)))+
    at(356,198,rect(0,0,888,525,'url(#bgGlow)',line,11)+rect(2,58,884,465,'url(#wallGrid)')+
      icon(badges[n],21,19,mint,23)+text(56,39,headlines[n],20,ink,650)+text(696,38,tips[n],14,soft,400,'end')+
      hit('action','zoom','切换主图大小',rect(720,12,150,36,'#173248',line,6)+icon('maximize-2',736,21,mint,18)+text(767,36,zoom?'还原看板':'放大内容区',15,mint,500))+
      path('M18 60H870')+at(4,71,art))+tasks(active,orders)+'</svg>';
}
module.exports={board,titles,headlines,initial};

