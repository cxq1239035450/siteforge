const fs=require('fs'),mint='#58ebc9',blue='#91c7ff',hot='#ff9386',gold='#ffce7c',dim='#92abbe',white='#f3f8ff',line='#2b4356'
const map=(n,f)=>Array.from({length:n},(_,i)=>f(i)).join('')
const r=(x,y,w,h,c='#0f2334',s=line,b=10)=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${b}" fill="${c}" stroke="${s}"/>`
const t=(x,y,v,z=15,c=white,a='start',w=500)=>`<text x="${x}" y="${y}" font-size="${z}" fill="${c}" text-anchor="${a}" font-weight="${w}">${v}</text>`
const p=(d,c=line,f='none',w=1,attr='')=>`<path d="${d}" stroke="${c}" fill="${f}" stroke-width="${w}" ${attr}/>`
const dot=(x,y,c=mint,b=4)=>`<circle cx="${x}" cy="${y}" r="${b*2.3}" fill="${c}" opacity=".12"/><circle cx="${x}" cy="${y}" r="${b}" fill="${c}"/>`
const flow=(d,c=mint)=>p(d,c,'none',2,'opacity=".24"')+p(d,c,'none',2,'class="flow" stroke-dasharray="6 38"')
const group=(i,s)=>`<g data-i="${i}" tabindex="0" role="button" aria-label="${modules6[i]}">${s}</g>`
const box=(x,y,b,h,c)=>p(`M${x-b} ${y}l${b} ${b/2}v${-h}l${-b} ${-b/2}z`,c,'#16374c')+p(`M${x+b} ${y}l${-b} ${b/2}v${-h}l${b} ${-b/2}z`,c,'#0b2638')+p(`M${x-b} ${y-h}l${b} ${-b/2} ${b} ${b/2} ${-b} ${b/2}z`,c,c,1,'fill-opacity=".34"')
const titles=['网页现场','立体工作站','站点关系图','技术体检','派单进度']
const modules6=['站点数据看板','长期对话与选区改版','SEO/GEO 优化','网站结构优化','文章发布','巡检与 FAQ 飞轮']
const agents=['数据与转化监测员','网页视觉设计师','SEO/GEO 巡检员','站内结构架构师','内容与 FAQ 主笔','流量与爬虫守门员']
const hues=[blue,'#c4adff',hot,'#65dfef',gold,mint]
const values=['24 条询盘','1 份候选稿','92 分','186 页','2 篇待审','418 次抓取']
const notes=['AI 来源 6 条','首页首屏 · 待复核','3 条失效链接','4 页缺少入口','已发布 36 篇','1 条 FAQ 待审']
const jobs=['核对 AI 来源询盘','复核首页移动端首屏','修复产品页的失效链接','为孤岛页补充分类入口','审核压力传感器选型指南','核对 FAQ 中的量程参数']
const nexts=['检查 6 条询盘的来源页与产品记录','检查 375px 下标题与按钮是否重叠','核对 3 条链接的目标页面，再发起复测','从产品分类页添加 4 个相关链接','对照规格表核实精度与介质要求','确认资料版本后再发布问答']
const short=['询盘','改版','巡检','结构','文章','问答']
const tr=(x,y,s)=>`<g transform="translate(${x} ${y})">${s}</g>`
const mid=(x,y,s,c=white,z=15)=>t(x,y,s,z,c,'middle',600)
const frame=(x,y,w,h)=>r(x,y,w,h,'#0a1c2b',line,7)
const spark=(x,y,i,c)=>p('M'+x+' '+y+map(14,j=>'l7 '+[4,-8,2,-6,5,-3,7,-4,-6,1,-4,4,-6,2][(i+j)%14]),c,'none',2)
const label=(x,y,i,w=130)=>group(i,r(x-w/2,y-17,w,34,'#102c40',hues[i],6)+mid(x,y+5,short[i]+' · '+['24 条','1 份','3 项','4 页','2 篇','1 条'][i],hues[i],14))
/** 把运营任务定位到页面区块。 */
function page(){
return frame(180,57,440,279)+dot(198,73,hot,3)+dot(211,73,gold,3)+dot(224,73,mint,3)+mid(400,78,'HUANYU   /   首页预览',dim,12)+r(195,93,410,121,'#173952',line,4)+t(214,126,'工业压力传感器',22,white,'start',700)+t(214,150,'过程控制与设备监测',14,dim)+r(213,167,88,29,mint,mint,4)+mid(257,187,'获取报价','#092433',13)+map(15,j=>p('M410 '+(110+j*6)+'q45 -28 88 0t96 0','#29516b'))+map(9,j=>box(502,196-j*9,[13,16,22,23,23,22,17,12,10][j],8,blue))+map(3,j=>frame(195+j*139,227,131,93)+mid(260+j*139,257,['产品目录','选型指南','常见问题'][j])+map(3,k=>r(210+j*139,270+k*11,96-k*14,3,line,'none',1)))+map(6,i=>{let x=i<3?80:720,y=99+i%3*94,a=[257,216,259,260,399,537][i],b=[181,120,310,238,282,301][i];return flow('M'+x+' '+y+'H'+(x<400?160:640)+'L'+a+' '+b,hues[i])+dot(a,b,hues[i])+label(x,y,i)})
}
/** 展示六个岗位与中央站点的作业连接。 */
function stations(){
return map(18,i=>p('M25 '+(i*27-180)+'l750 375 M775 '+(i*27-180)+'l-750 375','#173245'))+map(6,i=>flow('M400 203L'+(i<3?212:588)+' '+(93+i%3*109),hues[i]))+box(400,228,98,10,mint)+map(4,j=>box(400,207-j*17,61,12,mint))+mid(400,153,'AI',white,25)+mid(400,303,'环宇传感 · 主站',mint,16)+map(6,i=>{let x=i<3?212:588,y=103+i%3*109,c=hues[i];return group(i,box(x,y,59,8,c)+map(3,k=>box(x-28+k*28,y-5,18,14+((k+i)%3)*13,c)))+label(i<3?84:716,y-23,i)})
}
/** 按栏目显示页面间的引用和回链。 */
function graph(){
return map(6,i=>{let x=145+i%3*255,y=i<3?100:290,c=hues[i];return flow('M400 196L'+x+' '+y,c)+map(9,k=>{let a=k*.698,b=x+Math.cos(a)*96,d=y+Math.sin(a)*53;return p('M'+x+' '+y+'L'+b+' '+d,line)+dot(b,d,c,k%3+2)})+label(x,y,i)})+r(326,175,148,42,'#16453f',mint)+mid(400,202,'首页 · 186 页',mint)
}
/** 对照八层检查得分与异常位置。 */
function audit(){
return map(5,k=>p('M45 '+(92+k*48)+'H763','#244358'))+map(8,i=>{let x=85+i*90,v=[100,98,94,76,95,93,90,90][i],c=v<85?hot:mint;return box(x,267,32,1.56*v,c)+mid(x,242-1.56*v,v,c,18)+mid(x,314,'L'+(i+1),white,15)})+mid(400,349,'L4 低于 85 分目标值    ·    3 条失效链接待修复',hot)
}
/** 按当前进度排列可选任务。 */
function dispatch(){
return map(4,j=>mid(248+j*150,76,['已发现','AI 处理中','待复核','已完成'][j],dim,14))+map(6,i=>{let y=106+i*45,x=248+[3,2,1,1,2,0][i]*150,c=hues[i];return group(i,t(25,y+5,modules6[i],14)+p('M248 '+y+'H698',line,'none',2)+flow('M248 '+y+'H'+x,c)+map(4,k=>dot(248+k*150,y,248+k*150<=x?c:line,3))+r(x-46,y-14,92,28,'#143145',c,5)+mid(x,y+5,values[i],c,13))})
}
/** 沿用左右各三张运营卡与中间待办队列。 */
function board(n){
return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1440 900" font-family="Segoe UI,Microsoft YaHei,sans-serif"><style>.flow{animation:run 3s linear infinite}@keyframes run{to{stroke-dashoffset:-88}}[data-i]{cursor:pointer}[data-i]:hover,[data-i]:focus,.lit{filter:brightness(1.32)}@media(prefers-reduced-motion:reduce){.flow{animation:none}}</style>`+r(0,0,1440,900,'#081521','none',0)+p('M24 42l15 -8 -15 -9zM54 42l-15 -8 15 -9zM39 34V17m-8 0h16',mint,'none',2)+t(70,44,'环宇传感',25,white,'start',700)+t(198,43,'站点运营中心',17,dim)+t(982,42,'本站快照',15,dim)+r(1062,14,99,42,'#16443f',mint)+mid(1111,41,'模拟演示',mint)+t(1190,42,'14:32:08　　运营工作台　　全屏展示',14,dim)+r(18,72,1404,104)+map(5,i=>{let x=46+i*280;return t(x,105,['近 30 天询盘','其中 AI 来源','近 30 天访问','近 30 天抓取','技术体检'][i],16,dim)+t(x,152,['24 条','6 条','1,284 次','418 次','92 分'][i],29,white,'start',650)+spark(x+130,143,i,i%2?blue:mint)+(i<4?p('M'+(x+250)+' 93v61'):'')})+map(6,i=>{let c=hues[i];return tr(i<3?18:1136,192+i%3*233,group(i,r(0,0,286,220)+r(17,17,37,37,'#173248','none',7)+mid(35,42,['▥','◩','◎','⌘','▤','↻'][i],c,23)+t(65,32,modules6[i],17,white,'start',650)+t(65,54,agents[i],13,dim)+t(251,36,'↗',19,dim)+t(18,104,values[i],26,c,'start',650)+spark(163,101,i,c)+t(19,141,notes[i],15,dim)+p('M18 159h250')+dot(23,188,c,3)+t(37,194,jobs[i],15)+t(254,194,'›',19,c)))})+tr(320,192,r(0,0,800,375)+t(22,32,titles[n],19,white,'start',650)+t(776,31,'六个运营板块　 /　 方案 '+String(6+n).padStart(2,'0'),14,dim,'end')+[page,stations,graph,audit,dispatch][n]())+r(320,581,800,111)+`<g class="detail">${focusTask(2)}</g>`+r(320,706,800,172)+t(343,738,'待办队列',19,white,'start',650)+t(1094,736,'派单记录　　 待处理 5　　 已完成 1',14,dim,'end')+[2,1,4].map((i,k)=>group(i,p('M341 '+(750+k*40)+'h756')+t(345,777+k*40,k?'复核':'必改',15,k?gold:hot)+t(425,777+k*40,jobs[i],15)+t(1093,777+k*40,agents[i]+'　›',14,dim,'end'))).join('')+'</svg>'
}
/** 显示所选板块的处理建议。 */
function focusTask(i){return dot(350,613,hues[i])+t(371,621,jobs[i],20,white,'start',650)+t(1092,620,modules6[i],15,hues[i],'end')+t(344,664,'下一步',15,mint)+t(414,664,nexts[i],16,dim)}
const shots=titles.map((_,i)=>board(i))
shots.forEach((s,i)=>fs.writeFileSync(String(i+6).padStart(2,'0')+'.svg',s))
fs.writeFileSync('six.html',`<!doctype html><meta charset="utf-8"><title>SiteForge · 六板块数字孪生</title><style>body{margin:0;background:#081521;color:#b1c5d7;text-align:center;font:14px Microsoft YaHei}nav{position:sticky;top:0;padding:10px;background:#081521;z-index:3}button,a{font:inherit;background:#10283a;border:1px solid #2b4356;color:inherit;padding:8px 14px;border-radius:6px;margin:3px;cursor:pointer;text-decoration:none}button.active{color:#58ebc9;border-color:currentColor}main{display:grid;margin:auto;max-width:1600px}main.all{grid-template-columns:1fr 1fr;max-width:none}svg{width:100%}</style><nav><a href="index.html">前五版</a>${[...titles,'并排对比'].map((v,i)=>'<button onclick="show('+i+')">'+(i<5?String(i+6).padStart(2,'0')+'　':'')+v+'</button>').join('')}　点击左右板块查看下一步</nav><main>${shots.join('')}</main><script>const details=${JSON.stringify(agents.map((_,i)=>focusTask(i)))};
/** 展示单版或对比全部方案。 */
function show(n){document.querySelector('main').className=n===5?'all':'';document.querySelectorAll('button').forEach((b,i)=>b.classList.toggle('active',i===n));document.querySelectorAll('svg').forEach((s,i)=>s.style.display=n===5||n===i?'block':'none')}
show(0);document.querySelectorAll('[data-i]').forEach(g=>{g.onclick=()=>{document.querySelectorAll('.detail').forEach(d=>d.innerHTML=details[g.dataset.i]);document.querySelectorAll('[data-i]').forEach(a=>a.classList.toggle('lit',a.dataset.i===g.dataset.i))};g.onkeydown=e=>{if(e.key==='Enter')g.onclick()}})</script>`)

