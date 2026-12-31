const {mint,cyan,blue,amber,red,purple,ink,soft,dim,line,repeat,at,rect,text,path,dot,hit,icon}=require('./shared.cjs');
const {colors,names,units,previous,current,sources,parts,errors,signed,tone}=require('./data.cjs');
/** 将分项贡献按顺序相加，折线高度表示相对于上期的累计增量。 */
function waterfall(metric,pick){
  return text(25,25,'上期总量',14,dim)+text(444,25,'柱高表示分项增减  ·  每行独立刻度',14,dim,500,'middle')+
    text(853,25,'本期总量',14,dim,500,'end')+
    repeat(3,m=>{
      const c=colors[m],data=sources[m],w=554/data.length;
      const values=[0];
      for(const [,a,b] of data)values.push(values.at(-1)+b-a);
      const y=v=>83-46*(v-Math.min(...values))/(Math.max(...values)-Math.min(...values));
      return at(12,37+m*134,
        rect(0,0,864,124,m===metric?'#102e41':'#0c2133',m===metric?c:line,10)+
        hit('metric',m,names[m],rect(0,0,134,124,'transparent')+text(17,31,['询盘来源','访问页面','爬虫用途'][m],16,soft,600)+
          text(17,73,previous[m].toLocaleString('en-US'),29,ink,650)+text(17,103,'净增 '+signed(values.at(-1))+units[m],14,c,600))+
        path('M132 16v92M732 16v92')+
        path('M148 '+y(0)+'H719','#365569',1,'none','stroke-dasharray="2 4"')+
        data.map(([name,a,b],i)=>{
          const v=b-a,s=tone(v),x=155+w*i,from=y(values[i]),to=y(values[i+1]),sel=metric===m&&pick===i;
          return hit('factor',m+'-'+i,name,rect(x,6,w-8,112,sel?s:'transparent',sel?s:'none',6,'fill-opacity=".085" stroke-opacity=".65"')+
            path('M'+(x-9)+' '+from+'H'+(x+w*.27),'#92adbf',1.25,'none','stroke-dasharray="4 3" class="sweep"')+
            rect(x+w*.27,Math.min(from,to),w*.46,Math.max(2,Math.abs(to-from)),s,'none',3,'opacity="'+(sel?1:.8)+'"')+
            path('M'+(x+w*.73)+' '+to+'H'+(x+w-8),'#92adbf',1.25,'none','stroke-dasharray="4 3"')+
            text(x+w/2,Math.min(from,to)-8,signed(v),18,s,700,'middle')+text(x+w/2,108,name,15,sel?ink:soft,550,'middle'))
        }).join('')+
        text(797,60,current[m].toLocaleString('en-US'),29,c,650,'middle')+
        text(797,88,signed(100*values.at(-1)/previous[m],1)+'%',16,c,500,'middle'))
    })
}
/** 环内绝对贡献为两项绝对值之和，保留负贡献的方向。 */
function decomposition(metric,pick){
  const pair=parts(metric),d=current[metric]-previous[metric];
  const u=units[metric],alpha=pair[0][4]/(Math.abs(pair[0][4])+Math.abs(pair[1][4]));
  const c1=cyan,c2=pair[1][4]<0?red:mint;
  const ring=2*Math.PI*103;
  return text(444,28,['询盘量  =  访问次数  ×  每百次访问询盘数  ÷  100','访问次数  =  有访问的页面数  ×  每页平均访问','爬虫请求  =  被抓取页面数  ×  每页平均抓取'][metric],17,soft,550,'middle')+
    repeat(2,i=>{
      const c=i?c2:c1,selected=pick===i,[s,x,y,unit,z]=pair[i];
      const ratio=z/d;
      const value=v=>Number(v.toFixed(i?2:0)).toLocaleString('en-US');
      return hit('pick',i,s,at(i?617:12,64,
        rect(0,0,259,286,selected?'#143345':'#0f2537',selected?c:line,11)+
        icon(i?'activity':'chart-column',21,22,c,21)+text(51,39,i?'效率变化':'规模变化',17,c,650)+
        text(20,83,s+'（'+unit+'）',15,soft)+text(20,123,value(x)+'  →  '+value(y),24,ink,650)+
        path('M20 151H239')+text(20,183,'折合'+names[metric]+'变化',15,soft)+
        text(20,227,signed(z,2)+' '+u,29,c,650)+text(20,262,'占净增 '+signed(100*ratio,1)+'%',15,c,550)))+
        dot(444,207,103,'none','stroke="'+c+'" stroke-width="'+(selected?22:14)+'" stroke-dasharray="'+(Math.max(2,(i?1-alpha:alpha)*ring-5))+' '+ring+'" transform="rotate('+(-90+(i?alpha*360:0))+' 444 207)"')+
        path('M'+(i?562:271)+' 207h55',c,1.7,'none','stroke-dasharray="4 5" class="travel"')
    })+
    repeat(72,i=>path('M444 78v'+(i%6?4:8),i%6?'#436077':soft,1.5,'none','transform="rotate('+i*5+' 444 207)"'))+
    text(444,176,names[metric]+'净变化',16,soft,500,'middle')+text(444,229,signed(d),42,ink,700,'middle')+
    text(444,258,previous[metric]+' → '+current[metric]+' '+u,16,soft,500,'middle')+
    rect(12,371,864,57,'#112b3d',line,9)+text(32,406,'分解结果',15,soft,600)+
    text(440,407,signed(pair[0][4],2)+(pair[1][4]<0?'  −  ':'  +  ')+Math.abs(pair[1][4]).toFixed(2)+'  =  '+signed(d)+' '+u,21,ink,650,'middle')+
    text(851,406,'按绝对变化量绘环',13,dim,400,'end')
}
/** 以互斥响应组呈现全部请求，展示每组前后值与计数口径。 */
function breakdown(metric,pick){
  const data=errors[metric],total=j=>data.reduce((s,row)=>s+row[j],0),now=total(2),prev=total(1);
  const heading=['表单提交尝试','疑似真人请求','爬虫请求'][metric];
  const c=colors[metric],cols=[mint,blue,amber,red];
  let slot=63;
  const flow=data.map(([,a,b],i)=>{
    const h=b/now*286,y=slot,target=76+i*94;
    slot+=h;
    const d='M253 '+y+'C379 '+y+' 397 '+(target-h/10)+' 495 '+(target-h/10)+'v'+h/5+'C397 '+(target+h/10)+' 379 '+(y+h)+' 253 '+(y+h)+'Z';
    return hit('pick',i,'查看'+data[i][0],path(d,cols[i],1,cols[i],'fill-opacity="'+(i===pick?.39:.13)+'" stroke-opacity=".68"')+
      path('M253 '+(y+h/2)+'C379 '+(y+h/2)+' 397 '+target+' 495 '+target,cols[i],2,'none','class="travel" stroke-dasharray="4 26"')+
      rect(247,y,7,Math.max(1,h),cols[i],'none',1))
  }).join('');
  return text(19,24,'本期总量',14,soft,550)+text(514,24,'处理结果',14,soft)+text(674,24,'上期 → 本期',14,soft,500,'middle')+text(846,24,'变化',14,soft,500,'end')+
    rect(13,64,212,285,'#0e263b',line,11)+icon(['file-text','mouse-pointer-2','radar'][metric],99,96,c,40)+
    text(119,170,heading,17,soft,500,'middle')+text(119,224,now.toLocaleString('en-US'),39,c,650,'middle')+
    text(119,261,'上期 '+prev.toLocaleString('en-US')+' 次',15,soft,500,'middle')+text(119,304,signed(now-prev)+' 次',20,c,600,'middle')+
    flow+repeat(4,i=>{
      const [name,a,b]=data[i],col=cols[i];
      return hit('pick',i,name,at(492,37+i*94,
        rect(0,0,383,78,i===pick?'#183348':'#0f2536',i===pick?col:line,8)+dot(18,27,4,col)+
        text(32,33,name,16,ink,550)+text(198,34,a+' → '+b,18,soft,600,'middle')+text(358,34,signed(b-a),20,col,650,'end')+
        rect(18,52,267,6,line)+rect(18,52,267*b/now,6,col)+text(360,61,(100*b/now).toFixed(1)+'%',14,col,500,'end')))
    })+text(20,398,['提交尝试不等于有效询盘','访问中包含非 2xx 响应','请求可能包含探针拨测'][metric],14,dim)+
    text(20,421,'分流按本期数量绘制，点击右侧查看排查建议。',14,dim)
}
module.exports={waterfall,decomposition,breakdown};
