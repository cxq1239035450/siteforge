const {mint,blue,amber,red,purple,cyan,ink,soft,dim,line,tones,roles,repeat,at,rect,text,path,dot,icon,hit}=require('./shared.cjs');
const css=`@keyframes drift { to{stroke-dashoffset:-90} }
@keyframes breathe {50% {opacity:.36}}
.travel{animation:drift 4.5s linear infinite}
.sweep{animation:drift 8s linear infinite}
.signal,[data-node] > circle[fill-opacity=".23"]{animation:breathe 2.1s ease-in-out infinite}
[role=button]{cursor:pointer;outline:none}
[role=button]:hover,[role=button]:focus-visible{filter:brightness(1.24)}
[role=button]:focus-visible{outline:2px solid #58ebc9;outline-offset:2px}
.paused *{animation-play-state:paused!important}
@media(prefers-reduced-motion:reduce){*{animation:none!important}}`;
/** 柔和渐变区分仪表层次和六个岗位。 */
function defs(){
  return '<defs><style>'+css+'</style><radialGradient id="bgGlow"><stop stop-color="#13334a"/><stop offset="1" stop-color="#091b2b"/></radialGradient>'+
    '<pattern id="wallGrid" width="23" height="23" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r=".8" fill="#42738f" opacity=".32"/></pattern>'+
    tones.map((c,i)=>`<linearGradient id="tint${i}" x2="90%" y2="90%"><stop stop-color="${c}" stop-opacity=".075"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></linearGradient>`).join('')+'</defs>'
}
/** 绘制窗口期内的趋势，不将折线当作单次事件。 */
function spark(x,y,w,h,c,values){
  const pts=values.map((v,i)=>[x+w*i/(values.length-1),y+h-h*v/10]);
  const d='M'+pts.join('L');
  return path(d+'V'+(y+h)+'H'+x+'Z','none',0,c,'opacity=".09"')+path(d,c,1.8,'none','stroke-linejoin="round"')+dot(...pts.at(-1),2.8,c)
}
/** 沿用原看板五项指标顺序，分别绘制占比、走势和八层检查。 */
function header(paused,series){
  const amounts=['24','6','1,284','418','92'];
  const accents=[mint,blue,cyan,purple,mint];
  const trends=series?[series[0],[],series[1],series[2],[]].map(row=>row.map(v=>v*9/Math.max(...row))):[
    [1,3,2,2,4,2,6,5,2,3,5,3,6,4,5,8,6,6,8,7,9],[],
    [3,2,5,4,6,2,3,4,7,9,6,7,4,5,4,3,4,6,5,8,6,7,9,7],
    [1,3,2,4,5,3,2,5,8,4,5,2,3,7,8,6,4,3,5,6,9,7],[]];
  return at(25,16,path('M1 13l16 9-16 9ZM33 13l-16 9 16 9ZM17 21V4M9 4h16M11 1V9M23 1V9',mint,2.1)+dot(17,22,4,'#081521','stroke="'+mint+'" stroke-width="2"'))+
    text(75,46,'环宇传感',26,ink,650)+path('M202 23v26')+text(223,43,'站点运营中心',18,soft,500)+
    rect(1114,18,93,34,amber,'none',6)+text(1160,41,'模拟演示',15,'#302615',650,'middle')+text(1234,42,'14:32:08',17,soft,500)+
    hit('action','pause','切换动画',rect(1332,18,112,34,'#122b3e',line,6)+icon(paused?'play':'pause',1345,27,soft,16)+text(1371,41,paused?'继续动效':'暂停动效',15,soft))+
    hit('action','full','全屏展示',rect(1457,18,119,34,'#143346','none',6)+icon('maximize-2',1472,26,mint,18)+text(1500,41,'全屏展示',15,mint))+
    path('M24 69H1576M24 181H1576')+
    repeat(5,i=>{
      const c=accents[i];
      const u=[60,40,111,75,58][i];
      return at(44+i*312,80,(i?path('M-31 6V87'):'')+
        text(0,21,['近 30 天询盘','其中 AI 来源','近 30 天访问','近 30 天抓取','技术体检'][i],16,soft,500)+
        text(-1,66,amounts[i],38,i===0?mint:ink,650)+text(u-7,64,['条','条','次','次','分'][i],16,soft)+
        text(131,24,['较上期 +20%','占询盘 25%','较上期 +12%','较上期 +8%','7 / 8 层通过'][i],14,i===4?soft:c,500)+
        (i===1?rect(131,48,126,8,line)+rect(131,48,31.5,8,blue):
        i===4?repeat(8,j=>rect(131+j*16,47,12,10,j===3?red:mint,'none',2)):spark(131,38,126,33,c,trends[i])))
    })
}
/** 以各岗位熟悉的图形表达它的工作对象。 */
function mini(i){
  const c=tones[i];
  if(i===0)return repeat(14,j=>{const h=[8,16,13,25,16,15,23,31,19,29,40,27,34,45][j];return rect(j*7,45-h,4,h,c,'none',1,'opacity="'+(.27+j*.055)+'"')});
  if(i===1)return rect(12,0,78,46,'#102439',c,4)+path('M12 10H90',c)+dot(18,5,1,c)+dot(22,5,1,c)+rect(18,16,65,16,'#373b61',c,1,'stroke-dasharray="3 2"')+repeat(3,j=>rect(18+j*22,36,19,6,'#415076','none',1))+path('M66 23l6 23 4-7 7 7 5-5-8-7 8-3Z','#17243e',1.3,c);
  if(i===2)return at(52,23,repeat(3,k=>path('M'+repeat(8,j=>(j?'L':'')+Math.cos(j*.7854)*(k+1)*11+' '+Math.sin(j*.7854)*(k+1)*8.6)+'Z','#3d5268'))+
    path('M-33 0H33M0 -26V26M-23 -18L23 18M23 -18L-23 18','#3d5268')+path('M-32 0L-18 -14L0 -22L23 -18L28 0L10 8L0 22L-22 17Z',c,1.6,c,'fill-opacity=".26"')+dot(10,8,3,c));
  if(i===3)return path('M52 4V16M20 25V16H84V25M52 16V25M20 24V40M52 24V40',c,1.3)+path('M84 27V43',amber,1.3,'none','stroke-dasharray="2 3"')+rect(43,0,18,8,c,'none',2)+repeat(3,j=>rect(13+j*32,22,14,7,'#1e475d',c,2)+dot(20+j*32,43,3.7,j===2?amber:c));
  if(i===4)return repeat(3,j=>at(26+j*12,10-j*5,rect(0,0,33,37,'#193145',c,3)+repeat(4,k=>rect(6,8+k*6,k===3?12:21,2,k===0?c:'#667381','none',1))))+dot(81,36,10,'#614f35')+icon('timer',73,28,c,16);
  return path('M0 24H96','#325a62')+path('M0 24H9L14 14L20 33L25 22H32L37 25L43 2L50 44L57 18L61 24H72L77 14L82 26L87 22H96',c,2)+dot(96,22,6,c,'opacity=".2"')+dot(96,22,3,c)
}
/** 保留六个板块各自的主指标、次指标和待办入口。 */
function card(i,active){
  const m=roles[i],c=tones[i],selected=active===i;
  return at(i<3?24:1260,198+i%3*263,hit('node',i,m.name,
    rect(0,0,316,249,'#0e2233',selected?c:'#253f53',11,selected?'stroke-width="1.6"':'')+
    rect(0,0,316,249,'url(#tint'+i+')','none',11)+
    rect(18,18,39,39,c,'none',9,'opacity=".12"')+icon(m.icon,26,26,c,23)+
    text(69,33,m.name,18,ink,650)+text(69,55,m.agent,14,dim)+icon('arrow-up-right',279,22,selected?c:dim,18)+
    text(18,113,m.kpi,39,c,650)+text(51,110,m.unit,17,soft,500)+at(193,75,mini(i))+
    repeat(2,j=>text(19,150+j*29,m.facts[j][0],15,soft)+text(296,150+j*29,m.facts[j][1],15,ink,550,'end'))+
    path('M18 197H298')+dot(24,222,4,c)+text(39,228,m.work,15,c,550)+icon('chevron-right',282,214,c,17)))
}
module.exports={defs,card,header};
