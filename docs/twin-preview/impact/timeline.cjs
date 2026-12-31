const {mint,blue,amber,purple,ink,soft,dim,line,repeat,at,rect,text,path,dot,hit}=require('./shared.cjs');

const metrics=[
  {name:'询盘',unit:'条',color:mint,range:[0,6],now:[2,3,5,6,5,3],prev:[3,3,4,4,3,3]},
  {name:'疑似真人访问',unit:'次',color:blue,range:[150,270],now:[170,189,232,254,238,201],prev:[178,186,192,208,198,184]},
  {name:'爬虫请求',unit:'次',color:purple,range:[40,100],now:[54,67,95,83,68,51],prev:[60,65,66,69,66,61]}
];
const events=[
  {name:'发布选型指南',period:2},
  {name:'调整询价按钮',period:3},
  {name:'限制训练爬虫',period:5}
];
const x0=182,step=114;
/** 将五天的汇总值标在对应时段中央，事件线对齐时段起点。 */
function cx(j){return x0+step*(j+.5)}
/** 按同月日期区间配对本期与上期。 */
function legend(){
  return repeat(2,i=>at(20,27+i*28,
    path('M0 0H30',i?dim:mint,2,'none',i?'stroke-dasharray="5 4"':'')+
    dot(15,0,3.5,i?'#0c2033':mint,'stroke="'+(i?dim:mint)+'"')+
    text(41,5,(i?'11':'12')+' 月 1–30 日',14,i?soft:ink,500)));
}
/** 用引线把事件按钮关联至变更当天，以竖线区分前后两个五日窗口。 */
function eventButton(i,pick){
  const {name,period}=events[i],selected=pick===i,stroke=selected?amber:'#527086';
  const x=x0+i*230,y=13,boundary=x0+step*period;
  const date='12/'+(period*5+1);
  const tail=Math.min(x+194,Math.max(x+26,boundary));
  return path('M'+tail+' 61L'+boundary+' 80V393',stroke,selected?1.7:1.1,'none',selected?'':'stroke-dasharray="4 5"')+
    dot(boundary,80,4,stroke,'stroke="#0a1b2b" stroke-width="1.5"')+
    hit('pick',i,name,at(x,y,
      rect(0,0,224,48,selected?'#37312a':'#112b40',selected?amber:'#365064',8)+
      text(16,30,date,15,selected?amber:soft,600)+path('M69 14V34',selected?'#80613b':'#405a6e')+
      text(82,30,name,16,selected?amber:ink,600)+
      path(selected?'M200 21l5 5 5-5':'M203 19l5 5-5 5',selected?amber:dim,1.8)));
}
/** 每条轨道独立标尺，直接标注两期的实际数量。 */
function series(i,metric){
  const {name,unit,color,range,now,prev}=metrics[i],active=i===metric;
  const sum=values=>values.reduce((n,v)=>n+v,0);
  const y=v=>73-48*(v-range[0])/(range[1]-range[0]);
  const trace=values=>'M'+values.map((v,j)=>cx(j)+' '+y(v)).join('L');
  const total=sum(now),delta=total-sum(prev);
  const grid=repeat(3,k=>{
    const value=range[1]-k*(range[1]-range[0])/2;
    return text(171,y(value)+4,value,12,dim,500,'end')+path('M182 '+y(value)+'H866',line,1,'none','opacity=".7"');
  });
  const marks=repeat(6,j=>{
    const x=cx(j),v=y(now[j]),w=y(prev[j]),above=v<=w;
    return dot(x,w,3.4,'#0d2536','stroke="#9cb2c4" stroke-width="1.5"')+
      dot(x,v,active?8:6,color,'opacity=".14"')+dot(x,v,active?4.2:3.6,color,'stroke="#0c2030" stroke-width="1"')+
      text(x,v+(above?-9:19),now[j],active?16:15,color,650,'middle')+
      text(x,w+(above?17:-9),prev[j],13,soft,500,'middle');
  });
  return at(0,84+104*i,
    (active?rect(7,0,874,99,color,'none',8,'opacity=".06"')+rect(7,8,3,82,color,'none',1.5):'')+
    text(22,25,name,15,active?ink:soft,550)+
    text(22,58,total.toLocaleString('en-US'),27,color,650)+text([59,100,73][i],57,unit,14,soft)+
    text(22,83,'环比 '+(delta>=0?'+':'')+delta,14,color,550)+
    grid+path(trace(now)+'V73H'+cx(0)+'Z','none',0,'url(#periodFill'+i+')')+
    path(trace(prev),'#99afc0',1.5,'none','stroke-dasharray="5 5"')+
    path(trace(now),color,active?2.8:2,'none','stroke-linejoin="round"')+marks);
}
/** 在同一时间轴上复盘三项数据，选择事件只改变对照窗口。 */
module.exports=function timeline(metric=0,pick=0){
  const period=events[pick].period;
  return '<defs>'+metrics.map(({color},i)=>'<linearGradient id="periodFill'+i+'" x2="0" y2="1"><stop stop-color="'+color+'" stop-opacity=".25"/><stop offset="1" stop-color="'+color+'" stop-opacity=".01"/></linearGradient>').join('')+'</defs>'+
    legend()+repeat(7,j=>path('M'+(x0+j*step)+' 82V394',line,1,'none','opacity=".55"'))+
    rect(x0+step*period,82,step,312,amber,'none',0,'opacity=".055"')+
    repeat(3,i=>eventButton(i,pick))+repeat(3,i=>series(i,metric))+
    text(22,422,'每 5 天合计',14,dim,500)+
    repeat(6,j=>text(cx(j),422,(j*5+1)+'–'+(j*5+5)+' 日',14,j===period?amber:soft,j===period?600:500,'middle'));
};
