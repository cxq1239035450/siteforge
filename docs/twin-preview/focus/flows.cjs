const {mint,blue,amber,purple,cyan,ink,soft,dim,line,repeat,at,rect,text,path,dot,icon,hit}=require('./shared.cjs');
const inbound=[[6,3,1,2],[4,1,2,0],[0,2,2,1]];
const outbound=[[2,4,4,2],[1,3,2,1],[1,2,2,0]];
const products=['压力传感器','温度变送器','液位变送器'];
const hues=[mint,blue,purple];
const totals=[12,7,5], leftY=[89,190,286,367], midY=[111,236,344], rightY=[87,180,288,380];
/** 在两端端口分别累计宽度，保证每条流线反映真实样本数。 */
function ribbons(matrix,right,filter){
  const gap=6.8;
  const left=(right?midY:leftY).map((y,i)=>y-gap/2*(right?totals[i]:[10,6,5,3][i]));
  const end=(right?rightY:midY).map((y,i)=>y-gap/2*(right?[4,9,8,3][i]:totals[i]));
  const x=right?532:181, dx=167;
  return matrix.map((row,i)=>row.map((v,j)=>{
    if(!v)return '';
    const a=right?i:j,b=right?j:i,h=v*gap;
    const y=left[a],z=end[b],c=hues[i];
    left[a]+=h;end[b]+=h;
    const d=`M${x} ${y}c78 0 89 ${z-y} ${dx} ${z-y}v${h}c-78 0 -89 ${y-z} -${dx} ${y-z}Z`;
    return `<g opacity="${filter<0||filter===i?1:.09}">`+
      path(d,c,.65,'url(#band'+i+')','stroke-opacity=".6"')+
      path(`M${x} ${y+h/2}c78 0 89 ${z-y} ${dx} ${z-y}`,c,1.7,'none','class="travel" stroke-dasharray="4 41"')+'</g>'
  }).join('')).join('')
}
/** 为三个产品系列分别画出接口、探杆和外壳。 */
function sensor(i){
  const g='url(#flowMetal)';
  return '<g transform="rotate(28)">'+rect(-7,-24,14,16,'#071726','#7b98ae',2)+
    rect(-10,-13,20,6,g,'none',1)+rect(-12,-8,24,22,g,'none',3)+
    rect(-11,-3,22,10,['#176e76','#2366a0','#5953a2'][i],'none',0)+
    path('M-7 0h11m-11 3h6','#dae9ed',1)+
    rect(-8,14,16,5,g,'none',1)+rect(i===1?-2:-5,19,i===1?4:10,i===1?16:8,g,'none',1)+
    (i===0?repeat(4,j=>path('M-6 '+(20+j*2)+'h12','#526879')):'')+'</g>'
}
/** 以产品为交叉维度查看渠道和跟进状态，不推断单条询盘的完整路径。 */
module.exports=function flows(active,filter=-1){
  const defs='<defs><linearGradient id="flowMetal"><stop stop-color="#4d637b"/><stop offset=".33" stop-color="#edf6ff"/><stop offset="1" stop-color="#5e7f94"/></linearGradient>'+
    hues.map((c,i)=>`<linearGradient id="band${i}"><stop stop-color="${c}" stop-opacity=".54"/><stop offset=".5" stop-color="${c}" stop-opacity=".2"/><stop offset="1" stop-color="${c}" stop-opacity=".52"/></linearGradient>`).join('')+'</defs>';
  const left=['自然搜索','AI 推荐','直接访问','外部引荐'],right=['待跟进','已联系','已报价','已成交'];
  const sources=['search','sparkles','mouse-pointer-2','arrow-up-right'], states=['timer','circle-check','file-text','badge-check'];
  const summary=filter<0?'24 条询盘':products[filter]+' · '+totals[filter]+' 条';
  return defs+text(22,28,'获客来源',15,soft,600)+text(440,28,summary,15,ink,600,'middle')+text(858,28,'销售进度',15,soft,600,'end')+
    path('M112 23h204l-5 -4m5 4l-5 4 M564 23h204l-5 -4m5 4l-5 4','#44647a')+
    ribbons(inbound,false,filter)+ribbons(outbound,true,filter)+
    repeat(2,s=>repeat(4,i=>{
      const y=(s?rightY:leftY)[i],mat=s?outbound:inbound;
      const num=filter<0?mat.reduce((sum,row)=>sum+row[i],0):mat[filter][i];
      const c=s?[amber,cyan,blue,mint][i]:[cyan,purple,blue,amber][i];
      const h=[...[10,6,5,3],4,9,8,3][s*4+i]*6.8;
      return at(s?699:19,y,rect(0,-36,162,72,'#10283b',line,8)+
        rect(s?0:158,-h/2,4,h,c,'none',2)+
        icon((s?states:sources)[i],15,-11,c,22)+text(46,6,(s?right:left)[i],16,ink,500)+
        text(142,8,num,23,c,650,'end'))
    }))+repeat(3,i=>{
      const c=hues[i],h=totals[i]*6.8;
      return hit('product',i,products[i],at(348,midY[i],
        rect(0,-46,184,92,filter===i?'#1a414e':'#112c40',filter===i?ink:c,10)+
        rect(0,-h/2,4,h,c,'none',2)+rect(180,-h/2,4,h,c,'none',2)+at(34,0,sensor(i))+
        text(65,-10,products[i],16,ink,600)+text(65,23,totals[i]+' 条',20,c,650)+text(163,23,Math.round(totals[i]/24*100)+'%',14,soft,500,'end')))
    })+text(440,427,filter<0?'点击中间产品，查看该系列的询盘来源与销售进度':'再次点击所选产品，恢复全部询盘',13,dim,400,'middle')
}
