/** 将六个运营板块映射到调度塔周边的独立厂区。 */
module.exports = function factory(active = 2) {
  const nodes = [
    [304, 138, '#87ceff', '数据', '24 条询盘', 55],
    [183, 240, '#adbdff', '改版', '1 份候选', 133],
    [304, 342, '#ff9086', 'SEO', '3 条失效', 345],
    [576, 138, '#7fddf7', '结构', '4 页孤岛', 55],
    [697, 240, '#ffcd77', '文章', '2 篇待审', 133],
    [576, 342, '#63efcb', '巡检', '1 条 FAQ', 345],
  ]
  const mint = '#69ffdb', glass = 'url(#facGlass)', sky = '#69b4e3'
  const rep = (n, fn) => Array.from({length:n}, (_,i) => fn(i)).join('')
  const group = (x,y,s) => `<g transform="translate(${x} ${y})">${s}</g>`
  const rect = (x,y,w,h,f,r=0) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${f}"/>`
  const ellipse = (x,y,w,h,fill,c='none',sw=1) => `<ellipse cx="${x}" cy="${y}" rx="${w}" ry="${h}" fill="${fill}" stroke="${c}" stroke-width="${sw}"/>`
  const line = (d,c,w=1,rest='') => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" ${rest}/>`
  const txt = (x,y,v,c,s=14) => `<text x="${x}" y="${y}" fill="${c}" font-size="${s}" font-weight="600">${v}</text>`
  const defs = `<defs>
    <linearGradient id="facGlass" x1="0" x2="1" y1="0" y2=".7"><stop stop-color="#2f7897"/><stop offset=".29" stop-color="#26607f"/><stop offset=".31" stop-color="#163953"/><stop offset="1" stop-color="#0c273c"/></linearGradient>
    <linearGradient id="facRoof" x1="0" x2="1" y1="1" y2="0"><stop stop-color="#66a9c3"/><stop offset="1" stop-color="#214264"/></linearGradient>
    <linearGradient id="facSteel"><stop stop-color="#5988a4"/><stop offset=".25" stop-color="#bedfea"/><stop offset=".45" stop-color="#57849a"/><stop offset=".85" stop-color="#17354a"/><stop offset="1" stop-color="#416c88"/></linearGradient>
    <radialGradient id="facGlow"><stop stop-color="#22809c" stop-opacity=".5"/><stop offset="1" stop-color="#22809c" stop-opacity="0"/></radialGradient>
    <pattern id="facGrid" width="56" height="26" patternUnits="userSpaceOnUse"><path d="M0 13 28 0 56 13 28 26Z" stroke="#255570" stroke-width=".65" fill="none"/></pattern>
    <style>@keyframes facMove {to {stroke-dashoffset:-56}}.fac-flow {animation:facMove 2s infinite linear} @media(prefers-reduced-motion:reduce){.fac-flow{animation:none}}</style>
  </defs>`

  /** 在建筑两个朝向绘制玻璃幕墙、窗格和挑檐。 */
  function block(x,y,w,d,h,c,roof='url(#facRoof)',floors=0,metal=false) {
    const a=(w+d)/2,b=(w-d)/2
    const side=(l,rev)=>rect(0,0,l,h,metal?(rev?'#24475c':'#80a9b7'):rev?'#132e45':glass)
      +rep(floors,j=>group(0,2+(h-3)*j/floors,
        rect(1,0,l-2,(h-3)/floors*.72,'#091f33')+
        line('M3 2H'+(l-3),j%3===1?'#4c8aab':c,2,'stroke-dasharray="4 2 2 2 7 2"')))
      +rect(0,0,l,1.15,c)+rect(.3,0,.9,h,'#81b5ca')
    return group(x,y-h,`<g transform="matrix(1 .46 0 1 ${-a} ${-b*.46})">${side(w,false)}</g>
        <g transform="matrix(1 -.46 0 1 ${b} ${a*.46})">${side(d,true)}</g>
        <path d="M${-a} ${-b*.46}L${-b} ${-a*.46} ${a} ${b*.46} ${b} ${a*.46}Z" fill="${roof}" stroke="${c}" stroke-width=".75"/>`)
  }

  /** 制作有金属反光和环形指示灯的圆筒设备。 */
  function drum(x,y,r,h,c) {
    return group(x,y-h,ellipse(0,h,r,r*.42,'url(#facSteel)')+rect(-r,0,r*2,h,'url(#facSteel)')+
      line(`M-${r} ${h*.65} a${r} ${r*.42} 0 0 0 ${r*2} 0`,'#132d40',3)+
      line(`M-${r} ${h*.65} a${r} ${r*.42} 0 0 0 ${r*2} 0`,c,1)+
      ellipse(0,0,r,r*.42,'#577c90','#c9efff')+ellipse(0,0,r*.76,r*.31,'#193346',c))
  }

  /** 让生产、巡检、分析设施具有可辨识的外形。 */
  function facility(i,c) {
    switch (i) {
      case 0: return block(-25,-2,38,30,52,c,undefined,6)+block(-25,-54,22,15,5,sky)+
        block(21,-4,29,37,70,c,undefined,8)+block(21,-74,19,23,3,sky)+
        block(5,14,40,16,24,c,undefined,3)+rep(4,k=>block(40+k*6,8-3*k,3,4,8+k*3,c))
      case 1: return block(0,0,74,65,31,c,undefined,3,true)+
        rep(3,k=>block(-21+21*k,-41+9.66*k,16,57,8,c,'#31527f',1))+
        block(-37,9,23,14,17,sky,undefined,2)+drum(32,11,9,27,c)+drum(48,3,9,27,c)
      case 2: return block(-30,-4,42,32,26,c,undefined,3)+drum(-32,-31,13,8,c)+
        drum(5,6,28,22,c)+drum(5,-16,22,17,c)+drum(5,-33,15,17,c)+
        line('M5 -50v-28M-2 -63H12M-4 -58H14','#b9e0fa',2)+ellipse(5,-78,3,3,c)+
        ellipse(5,-74,27,11,'none',c,1.5)+ellipse(5,-74,40,16,'none',c,.65)+
        rep(3,k=>drum(40+k*8,11-5*k,6,22,c))
      case 3: return block(0,-14,65,24,31,c,undefined,3)+
        block(-33,3,22,35,47,c,undefined,5)+block(33,3,35,22,47,c,undefined,5)+
        block(0,2,34,10,12,sky,undefined,1)+
        line('M-32 -35L0 -20 32 -35 M-32 -30L0 -15 32 -30','#17283a',4)+
        line('M-32 -35L0 -20 32 -35 M-32 -30L0 -15 32 -30',c,2)+
        block(0,18,19,19,19,c,undefined,2)
      case 4: return block(26,-9,34,34,52,c,undefined,5)+block(26,-61,18,18,6,c)+
        block(-12,2,66,53,27,c,undefined,2,true)+rep(4,k=>block(-32+13*k,-35+6*k,9,44,3,'#83cded','#24466a'))+
        rep(3,k=>block(48-11*k,3+5*k,11,8,11,c,'#906735',1))
      default: return rep(3,k=>drum(-24+24*k,-8,13,27,c))+
        block(-23,6,26,32,24,c,undefined,2)+block(19,8,28,30,32,c,undefined,3)+
        drum(19,-24,10,13,c)+line('M19 -37L14 -59','#acd2e8',4)+
        `<g transform="translate(14 -58) rotate(23)"><path d="M-28 0Q0 40 28 0Z" fill="url(#facSteel)"/>${ellipse(0,0,28,9,'#225269',c,2)+line('M-21 0L0 -19 21 0M0 6V-19',c)+ellipse(0,-19,3,3,c)}</g>`
    }
  }

  /** 组合分层机房、玻璃主塔和顶部调度天线。 */
  function hub() {
    return group(440,240,ellipse(0,0,179,94,'url(#facGlow)')+
      ellipse(0,0,98,46,'#163b4d',mint)+ellipse(0,0,91,42,'#0e2939','#429fbc',2)+
      block(0,0,76,76,12,mint,undefined,1)+block(0,-12,64,64,19,sky,undefined,2)+
      rep(5,k=>block(0,-31-14*k,52,52,3,mint,'#276778')+
        block(0,-34-14*k,47,47,11,mint,'#224e5c',1))+
      block(0,-101,67,67,5,mint,'#336077')+block(0,-106,60,60,15,mint,undefined,2)+
      block(0,-121,44,44,6,mint,'#135369')+
      drum(0,-127,14,6,mint)+line('M0 -133V-169','#c4ffff',2)+
      ellipse(0,-169,22,9,'none','#5dcdbd')+ellipse(0,-169,12,5,'none',mint)+ellipse(0,-169,4,4,mint)+
      ellipse(0,-169,2,2,'white')+rect(-37,24,74,24,'#133b45',6)+txt(-25,41,'AI 调度',mint,14))
  }

  /** 为每座厂房设置道路、流动信号与选中标注。 */
  function lot(i) {
    const [x,y,c,label,value,ly]=nodes[i], selected=i===active, left=i<3
    const lx=left?14:711, tx=left?lx+155:lx, endX=x+(left?-49:49)
    const lead=i%3===1?`M${tx} ${ly}H${x}V${y-60}`:`M${tx} ${ly}H${endX+(left?-33:33)}L${endX} ${y-32}`
    return `<g data-node="${i}">`+
      group(x,y,ellipse(0,0,120,58,'url(#facGlow)')+
        block(0,7,101,101,8,selected?c:'#3c6e8b','#15374b')+
        block(0,-1,91,91,3,c,'#20445a')+
        (selected?line('M-109 2 0 -48 109 2 0 52Z',c,2,'stroke-dasharray="16 4"'):'')+
        facility(i,c)+rep(3,j=>block(-24+j*10,21+j*4.6,6,5,4,sky,'#204d62')))+
      line(lead,c,1.15)+ellipse(i%3===1?x:endX,y-(i%3===1?60:32),3,3,c)+
      group(lx,ly,`<rect y="-19" width="155" height="38" rx="7" fill="${selected?'#263341':'#102639'}" stroke="${selected?c:'#37536a'}" stroke-width="${selected?1.8:1}"/>`+
        ellipse(15,0,4,4,c)+txt(27,5,label,'#eef7ff',15)+line('M66 -8V8','#476074')+txt(76,5,value,c))+'</g>'
  }

  const route='M183 240 304 138H576L697 240 576 342H304Z'
  const signals=nodes.map(([x,y,c],i)=>{
    const d=`M${x} ${y}L440 240`
    return line(d,'#041625',15)+line(d,'#285268',10)+line(d,c,1)+line(d,c,i===active?5:3,'class="fac-flow" stroke-dasharray="12 44"')
  }).join('')
  return defs+rect(0,0,880,440,'url(#facGrid)')+ellipse(440,224,436,221,'url(#facGlow)')+
    line(route,'#18354a',42,'stroke-linejoin="round"')+line(route,'#0e2233',39,'stroke-linejoin="round"')+
    line(route,'#497288',1.3,'stroke-dasharray="7 7"')+signals+
    lot(0)+lot(3)+lot(1)+lot(4)+hub()+lot(2)+lot(5)
}
