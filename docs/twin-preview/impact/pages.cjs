const {mint,blue,red,purple,cyan,ink,soft,dim,line,repeat,at,rect,text,path,dot,hit}=require('./shared.cjs')

const pages=[
  ['压力产品页','压力变送器','PT SERIES',4,108,36],
  ['选型指南','如何选择量程','GUIDE',2,68,25],
  ['首页','环宇传感','HUANYU',-1,-21,-2],
  ['温度产品页','温度变送器','TT SERIES',-1,-25,-14],
  ['其他页面','技术支持','SUPPORT',0,8,-14]
]
const units=['询盘 · 条','访问 · 次','爬虫 · 次']
const maxDelta=[4,108,36]
const metricX=[550,672,794]

/** 使表格中的变化量始终带有明确的方向。 */
function signed(value){
  return value>0?'+'+value:value<0?'−'+(-value):'0'
}

/** 以同一套金属材质区分压力接口和温度探杆。 */
function instrument(temperature){
  const metal='url(#pgSteel)'
  return '<g transform="translate(183 42) rotate(38)">'+
    rect(-6,-42,12,11,metal,'none',1)+repeat(4,i=>path('M-6 '+(-40+i*2)+'l12-1','#30475b',.8))+
    path('M-6 -33H6L10 -28V-19H-10V-28Z','#506781',.8,'#0b1a2c')+
    rect(-12,-24,24,4,metal,'none',1)+rect(-12,-20,24,4,temperature?'#e4814d':'#169ab3','none',1)+
    rect(-13,-16,26,32,metal,'#557289',2)+rect(-10,-11,18,21,'#f2f9ff','none',1)+
    rect(-8,-9,14,4,'#236b95','none',.5)+path('M-8 -2H4M-8 0H5M-8 2H1','#45668a',.7)+
    repeat(8,j=>path('M'+(-8+j*1.6)+' 4v4','#1d4b69',j%3?.6:1.1))+
    rect(-9,16,18,3,metal,'none',1)+path('M-14 20l6-2h16l6 2v6l-6 2H-8l-6-2Z','#66879b',.7,metal)+
    rect(-6,19,12,8,'#dce6ef','none',0)+
    (temperature?rect(-2.5,28,5,22,metal,'none',1):rect(-8,28,16,13,metal,'none',1)+repeat(5,i=>path('M-8 '+(31+i*2)+'l16-1','#26455d',1)))+
    '</g>'
}

/** 按页面类型绘制模型中的图文内容。 */
function thumbnail(i){
  if(i===0||i===3)return dot(182,43,32,'none','stroke="#6bb4ce" stroke-dasharray="2 4" opacity=".7"')+instrument(i===3)
  if(i===1)return rect(165,17,38,47,'#709ab3','none',3)+
    rect(158,11,38,47,'#fafcff','none',2)+rect(162,16,29,11,'#2a81ae','none',1)+
    repeat(5,k=>rect(162,32+k*4,k===4?16:27,1.7,'#8eadc4','none',0))
  if(i===2)return path('M142 62L142 42L157 34V43L172 34V43L186 34V62Z','#76b3c6',.8,'#44a2ba')+
    rect(185,24,17,38,'#e1edf2','none',1)+rect(188,15,5,11,'#c9e6ef','none',.5)+
    repeat(3,k=>rect(190,29+8*k,7,5,'#4c8195','none',0))+
    repeat(8,k=>rect(146+5*k,49,3,8,'#1d4864','none',0))
  return path('M161 31h45v24h-10v8l-10-8h-25Z','none',0,'#5292b6')+
    path('M150 17h44v28h-27l-10 7v-7h-7Z','none',0,'#dcefff')+
    repeat(3,k=>dot(162+9*k,31,2.6,'#275578'))
}

/** 用分层透视网页组成站点模型，并把热点与对应数据行相连。 */
function layer(i,picked,c){
  const y=90+64*i, tone=picked?c:'#4584a7'
  const transform='matrix(1 -.115 -.43 .76 68 '+(y-13)+')'
  const panel=rect(0,0,250,76,'url(#pgFace)',tone,5)+
    rect(4,4,242,68,'url(#pgLines)','none',3)+rect(10,10,22,3,tone,'none',1)+
    repeat(3,k=>rect(37+k*14,10,10,3,'#6999b1','none',1))+
    text(14,34,pages[i][1],17,ink,650)+text(15,49,pages[i][2],10,cyan,600,'start','letter-spacing="1.3"')+
    rect(15,56,54,9,picked?c:'#5a9ab6','none',2)+
    path('M26 60.5H43M50 60.5H59l-3 -2m3 2l-3 2','#114265',1.2)+thumbnail(i)
  const d='M304 '+y+'H368'
  return '<g transform="'+transform+'">'+
    path('M2 74L6 83H251L254 80V6L249 1V75Z',tone,.7,'#0a273c')+
    panel+path('M18 79h83M124 79h32',tone,1.3)+'</g>'+
    path(d,tone,picked?2:1.2)+
    (picked?path(d,ink,2.2,'none','class="travel" stroke-dasharray="5 25"'):'')+
    dot(301,y,picked?12:8,c,'fill-opacity=".19" stroke="'+tone+'"')+
    dot(301,y,picked?5.8:4,c,'stroke="#071b2a" stroke-width="1.4"')+dot(366,y,3.4,tone)
}

/** 以列为单位统一刻度，正负变化分别从中轴向右、向左延伸。 */
function changeCell(i,j,focused){
  const value=pages[i][j+3], color=value>0?mint:value<0?red:dim
  const w=Math.abs(value)*44/maxDelta[j]
  return at(metricX[j],0,
    text(0,2,signed(value),focused?22:19,color,focused?700:550,'middle')+
    rect(-44,12,88,5,'#294458','none',2)+
    (w?rect(value>0?0:-w,12,w,5,color,'none',1.8):'')+
    path('M0 9V20','#89a7bb',1))
}

/** 将可点击的五个页面分组和三项同期变化量对齐。 */
module.exports=function pagesView(metric=0,pick=0){
  const highlight=[mint,cyan,purple][metric]
  const defs='<defs><linearGradient id="pgSteel"><stop stop-color="#2b445d"/><stop offset=".25" stop-color="#c6d7e5"/><stop offset=".47" stop-color="#fff"/><stop offset=".65" stop-color="#9bb5c9"/><stop offset=".85" stop-color="#4b657c"/><stop offset="1" stop-color="#d9ecfa"/></linearGradient>'+
    '<linearGradient id="pgFace" x2=".96" y2=".22"><stop stop-color="#103350"/><stop offset=".72" stop-color="#185179"/><stop offset="1" stop-color="#0d334e"/></linearGradient>'+
    '<pattern id="pgLines" width="12" height="12" patternUnits="userSpaceOnUse"><path d="M0 12V0H12" fill="none" stroke="#9edbff" stroke-opacity=".11"/></pattern></defs>'
  return defs+text(28,27,'环宇传感',16,ink,650)+text(107,27,'/  页面分组',14,dim)+
    text(383,34,'页面范围',15,soft,550)+
    rect(metricX[metric]-55,4,110,428,highlight,highlight,9,'fill-opacity=".054" stroke-opacity=".26"')+
    repeat(3,j=>text(metricX[j],34,units[j],16,j===metric?highlight:soft,600,'middle'))+
    path('M368 52H860')+
    [4,3,2,1,0].map(i=>{
      const picked=i===pick,c=pages[i][metric+3]>0?mint:pages[i][metric+3]<0?red:soft
      return hit('pick',i,pages[i][0],
        layer(i,picked,c)+
        at(369,90+i*64,rect(0,-29,491,58,picked?c:'transparent',picked?c:'none',7,'fill-opacity=".073" stroke-opacity=".88"')+
          text(14,6,pages[i][0],16,picked?ink:soft,picked?650:500))+
        at(0,90+i*64,repeat(3,j=>changeCell(i,j,j===metric))))
    }).join('')+
    path('M369 381H860')+text(383,416,'全站净变化',16,ink,650)+
    repeat(3,j=>text(metricX[j],417,signed(pages.reduce((s,p)=>s+p[j+3],0)),21,mint,700,'middle'))+
    text(36,428,'较上期增加',13,soft)+dot(23,423,4,mint)+text(155,428,'较上期减少',13,soft)+dot(142,423,4,red)
}
