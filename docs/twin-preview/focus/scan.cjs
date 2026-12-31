const {mint,blue,amber,red,purple,cyan,ink,soft,dim,line,repeat,at,rect,text,path,dot,icon,hit}=require('./shared.cjs');
const groups=[
  ['核心入口',6,0,blue,'询盘入口 4 页'],
  ['多语种页面',16,1,purple,'首页改版 1 份'],
  ['产品中心',96,2,cyan,'失效 3 页 · 孤立 2 页'],
  ['行业应用',20,3,'#68e6bb','需增设 4 个链接'],
  ['技术文章',36,4,amber,'2 篇缺少入口'],
  ['服务支持',12,5,mint,'1 条 FAQ 待审']
];
const order=[3,4,5,2,1,0];
/** 由角度和半径定位页面刻度。 */
function polar(r,a){return [440+Math.cos(a*Math.PI/180)*r,220+Math.sin(a*Math.PI/180)*r].map(v=>+v.toFixed(2))}
/** 串起同一栏目对应的环形扇区。 */
function arc(r,a,b){return 'M'+polar(r,a)+'A'+r+' '+r+' 0 '+(b-a>180?1:0)+' 1 '+polar(r,b)}
/** 每个外圈刻度代表一个页面，按栏目着色，并突出链接异常。 */
module.exports=function scan(active,problems=false){
  let s='<defs><radialGradient id="scAura"><stop stop-color="#214e66"/><stop offset=".64" stop-color="#0c283c"/><stop offset="1" stop-color="#0a1d2d"/></radialGradient></defs>'+
    dot(440,220,211,'url(#scAura)')+repeat(5,i=>dot(440,220,89+i*29,'none','stroke="#29475e"'))+
    repeat(24,i=>path('M'+polar(89,i*15)+'L'+polar(204,i*15),'#1a3a4f'))+
    repeat(120,i=>path('M'+polar(202,i*3)+'L'+polar(i%5?206:211,i*3),i%5?'#456477':'#97b9cd',1.2));
  let angle=-90;
  for(const i of order){
    const [name,count,id,c,desc]=groups[i];
    const a=angle+1.4, b=angle+60-1.4,selected=active===id;
    angle+=60;
    const left=i<3, y=78+(i%3)*135, x=left?12:670;
    const anchor=polar(197,(a+b)/2);
    const h=selected?c:'#335168';
    let g=path(arc(106,a,b),c,selected?23:16,'none','opacity="'+(selected?'.8':'.32')+'"')+
      path(arc(94,a,b),h,2)+path(arc(191,a,b),h,2);
    const rows=Math.ceil(count/24);
    g+=repeat(count,j=>{
      const row=Math.floor(j/24),col=j%24, columns=Math.min(24,count-row*24);
      const r=183-row*16, gap=(b-a)/columns;
      const start=a+col*gap+.28;
      const err=i===2&&[5,33,63].includes(j),orphan=((i===2||i===4)&&[4,16].includes(j));
      const color=err?red:orphan?amber:c;
      return path(arc(r,start,start+gap-.53),color,err||orphan?14:11,'none','opacity="'+(err||orphan?1:problems?.12:selected?.96:.6)+'"')+
        ((err||orphan)?dot(...polar(r,start+gap/2),2.1,ink):'')
    });
    const [u,v]=polar(106,(a+b)/2);
    g+=text(u,v+5,count,16,selected?'#071c2b':ink,700,'middle')+
      path('M'+anchor+'H'+(left?220:660)+'V'+y+'H'+(left?210:670),h,1.2)+dot(...anchor,3,c)+
      at(x,y,rect(0,-49,198,98,selected?'#16354a':'#0e2436',h,9)+icon(['mouse-pointer-2','globe','box','network','file-text','badge-check'][i],14,-32,c,19)+
        text(40,-16,name,16,ink,600)+text(182,-16,count+' 页',14,c,600,'end')+
        rect(15,0,168,4,line,'none',2)+rect(15,0,168*count/96,4,c,'none',2)+
        text(15,30,desc,14,i===2?red:i===4?amber:soft));
    s+=hit('node',id,name,g)
  }
  return s+dot(440,220,84,'#0a2032','stroke="#32536a"')+
    path(arc(79,-88,170),mint,1.6,'none','class="sweep" stroke-dasharray="2 5"')+
    text(440,193,problems?'异常页面':'全站页面',15,soft,500,'middle')+
    text(440,241,problems?'7':'186',46,problems?red:ink,650,'middle')+
    text(440,267,problems?'失效 3  ·  孤立 4':'可达率 97.8%',14,problems?amber:mint,500,'middle')+
    hit('filter',1,'切换异常页面',rect(18,408,186,28,problems?'#583635':'#122e40',problems?red:line,6)+
      text(111,427,problems?'查看所有页面':'仅突出 7 个异常页面',14,problems?red:mint,500,'middle'))+
    dot(689,423,4,red)+text(700,428,'失效链接',13,soft)+dot(778,423,4,amber)+text(789,428,'孤立页',13,soft)
}
