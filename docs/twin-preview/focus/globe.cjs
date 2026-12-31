// 陆地点阵取自 Natural Earth 1:50m 陆地轮廓（公有领域），正射投影中心为东经 110°、北纬 24°。
// https://www.naturalearthdata.com/downloads/50m-physical-vectors/50m-land/
const land = 'M0 -78h0.1M-12 -77h6.1M4 -77h0.1M6 -77h2.1M10 -77h2.1M-17 -76h15.1M2 -76h2.1M6 -76h0.1M8 -76h1.1M11 -76h1.1M15 -76h0.1M17 -76h0.1M-18 -75h21.1M5 -75h0.1M8 -75h0.1M14 -75h0.1M16 -75h2.1M20 -75h1.1M-23 -74h0.1M-11 -74h6.1M14 -74h0.1M17 -74h2.1M22 -74h2.1M-26 -73h1.1M23 -73h4.1M24 -72h5.1M26 -71h6.1M-17 -70h1.1M-14 -70h1.1M26 -70h8.1M26 -69h10.1M25 -68h13.1M-39 -67h0.1M-29 -67h2.1M26 -67h10.1M38 -67h1.1M-41 -66h0.1M-37 -66h11.1M28 -66h8.1M-42 -65h0.1M-38 -65h11.1M-3 -65h0.1M29 -65h1.1M32 -65h4.1M38 -65h0.1M-44 -64h0.1M-40 -64h4.1M-34 -64h0.1M-31 -64h4.1M-16 -64h2.1M-12 -64h0.1M-4 -64h2.1M24 -64h0.1M32 -64h7.1M-45 -63h0.1M-42 -63h0.1M-40 -63h2.1M-35 -63h8.1M-19 -63h1.1M-2 -63h1.1M30 -63h0.1M33 -63h0.1M35 -63h4.1M-47 -62h0.1M-43 -62h3.1M-37 -62h9.1M-20 -62h0.1M-2 -62h0.1M0 -62h0.1M9 -62h1.1M25 -62h6.1M36 -62h5.1M-48 -61h3.1M-43 -61h0.1M-38 -61h5.1M-29 -61h0.1M-27 -61h0.1M-24 -61h0.1M-8 -61h8.1M23 -61h0.1M25 -61h4.1M31 -61h0.1M38 -61h0.1M40 -61h0.1M42 -61h0.1M-49 -60h3.1M-39 -60h0.1M-37 -60h5.1M-30 -60h2.1M-26 -60h0.1M-24 -60h0.1M-21 -60h0.1M-17 -60h2.1M-12 -60h12.1M15 -60h0.1M19 -60h1.1M22 -60h8.1M43 -60h0.1M-50 -59h4.1M-43 -59h0.1M-41 -59h18.1M-21 -59h1.1M-18 -59h4.1M-12 -59h16.1M6 -59h1.1M13 -59h17.1M-52 -58h35.1M-15 -58h23.1M10 -58h23.1M-53 -57h35.1M-16 -57h48.1M45 -57h0.1M-54 -56h33.1M-19 -56h0.1M-17 -56h50.1M-55 -55h88.1M-54 -54h86.1M-54 -53h83.1M31 -53h1.1M-57 -52h0.1M-55 -52h82.1M31 -52h0.1M-58 -51h85.1M31 -51h0.1M-59 -50h1.1M-56 -50h84.1M31 -50h2.1M-57 -49h81.1M27 -49h0.1M31 -49h3.1M-61 -48h0.1M-59 -48h81.1M31 -48h3.1M-62 -47h2.1M-58 -47h3.1M-52 -47h72.1M32 -47h3.1M-59 -46h3.1M-52 -46h72.1M32 -46h2.1M-60 -45h3.1M-53 -45h0.1M-50 -45h71.1M33 -45h2.1M-64 -44h0.1M-59 -44h1.1M-52 -44h72.1M34 -44h1.1M-65 -43h0.1M-61 -43h0.1M-52 -43h71.1M35 -43h1.1M-62 -42h0.1M-60 -42h3.1M-53 -42h72.1M21 -42h0.1M-66 -41h0.1M-61 -41h5.1M-53 -41h6.1M-45 -41h65.1M23 -41h2.1M-66 -40h0.1M-61 -40h4.1M-53 -40h3.1M-44 -40h70.1M-67 -39h0.1M-61 -39h5.1M-53 -39h3.1M-47 -39h0.1M-45 -39h69.1M26 -39h0.1M-68 -38h1.1M-61 -38h10.1M-47 -38h71.1M27 -38h0.1M-68 -37h0.1M-66 -37h0.1M-61 -37h10.1M-48 -37h73.1M27 -37h1.1M-69 -36h2.1M-60 -36h9.1M-48 -36h73.1M-69 -35h3.1M-62 -35h0.1M-60 -35h8.1M-48 -35h74.1M28 -35h0.1M-70 -34h3.1M-61 -34h9.1M-48 -34h73.1M29 -34h0.1M35 -34h0.1M-70 -33h3.1M-62 -33h8.1M-50 -33h75.1M-71 -32h5.1M-63 -32h9.1M-50 -32h75.1M-71 -31h5.1M-63 -31h8.1M-50 -31h75.1M31 -31h0.1M-71 -30h17.1M-51 -30h75.1M30 -30h3.1M-72 -29h18.1M-51 -29h75.1M29 -29h2.1M-72 -28h95.1M29 -28h0.1M31 -28h0.1M-73 -27h95.1M30 -27h0.1M-73 -26h5.1M-66 -26h86.1M30 -26h0.1M-73 -25h5.1M-66 -25h85.1M30 -25h1.1M-74 -24h5.1M-67 -24h86.1M31 -24h0.1M-74 -23h5.1M-67 -23h77.1M13 -23h6.1M31 -23h0.1M-74 -22h5.1M-67 -22h7.1M-58 -22h71.1M16 -22h2.1M30 -22h1.1M-75 -21h6.1M-67 -21h6.1M-58 -21h67.1M12 -21h1.1M17 -21h2.1M30 -21h1.1M-75 -20h5.1M-67 -20h6.1M-58 -20h66.1M18 -20h1.1M29 -20h3.1M-75 -19h5.1M-67 -19h6.1M-58 -19h67.1M19 -19h1.1M28 -19h3.1M-75 -18h5.1M-67 -18h6.1M-58 -18h70.1M18 -18h3.1M27 -18h5.1M-76 -17h6.1M-68 -17h7.1M-57 -17h68.1M19 -17h1.1M25 -17h3.1M-76 -16h6.1M-68 -16h7.1M-57 -16h0.1M-55 -16h65.1M18 -16h2.1M23 -16h1.1M26 -16h0.1M28 -16h0.1M-76 -15h5.1M-68 -15h7.1M-55 -15h65.1M25 -15h0.1M-76 -14h5.1M-68 -14h7.1M-57 -14h0.1M-55 -14h66.1M22 -14h2.1M-76 -13h5.1M-68 -13h8.1M-58 -13h1.1M-54 -13h66.1M24 -13h0.1M-77 -12h6.1M-68 -12h11.1M-53 -12h65.1M24 -12h0.1M-77 -11h6.1M-68 -11h11.1M-53 -11h0.1M-50 -11h63.1M24 -11h0.1M-77 -10h6.1M-68 -10h12.1M-48 -10h60.1M-77 -9h6.1M-69 -9h13.1M-48 -9h60.1M-77 -8h6.1M-69 -8h13.1M-48 -8h61.1M-77 -7h6.1M-69 -7h12.1M-47 -7h60.1M-77 -6h6.1M-69 -6h11.1M-47 -6h59.1M-77 -5h6.1M-69 -5h10.1M-46 -5h58.1M-77 -4h13.1M-62 -4h2.1M-46 -4h58.1M-77 -3h6.1M-68 -3h1.1M-65 -3h0.1M-46 -3h1.1M-43 -3h54.1M-77 -2h6.1M-43 -2h54.1M14 -2h0.1M-77 -1h6.1M-44 -1h19.1M-23 -1h32.1M13 -1h1.1M17 -1h0.1M-78 0h9.1M-44 0h20.1M-22 0h30.1M13 0h1.1M-77 1h9.1M-44 1h16.1M-23 1h31.1M13 1h0.1M-77 2h11.1M-63 2h0.1M-44 2h15.1M-22 2h26.1M-77 3h11.1M-44 3h14.1M-22 3h19.1M-1 3h3.1M-77 4h11.1M-44 4h12.1M-20 4h15.1M0 4h0.1M-77 5h10.1M-44 5h10.1M-20 5h15.1M0 5h0.1M-77 6h10.1M-44 6h9.1M-20 6h14.1M-1 6h2.1M-77 7h9.1M-43 7h6.1M-19 7h13.1M-1 7h1.1M15 7h0.1M-77 8h8.1M-43 8h5.1M-19 8h14.1M14 8h1.1M-77 9h8.1M-43 9h5.1M-20 9h16.1M14 9h2.1M-77 10h7.1M-43 10h5.1M-19 10h0.1M-16 10h13.1M13 10h2.1M-77 11h7.1M-43 11h5.1M-15 11h12.1M14 11h0.1M-77 12h5.1M-42 12h3.1M-15 12h13.1M15 12h0.1M-76 13h3.1M-42 13h3.1M-15 13h13.1M15 13h0.1M-76 14h2.1M-42 14h3.1M-15 14h14.1M14 14h0.1M18 14h0.1M-76 15h2.1M-42 15h2.1M-14 15h0.1M-10 15h8.1M15 15h1.1M18 15h0.1M20 15h0.1M-76 16h2.1M-38 16h0.1M-23 16h0.1M-14 16h0.1M-9 16h7.1M16 16h0.1M20 16h0.1M-76 17h2.1M-38 17h1.1M-15 17h0.1M-8 17h6.1M16 17h0.1M-75 18h1.1M-38 18h1.1M-15 18h0.1M-8 18h5.1M17 18h2.1M-75 19h1.1M-38 19h1.1M-15 19h0.1M-6 19h1.1M21 19h0.1M-75 20h2.1M-38 20h0.1M-15 20h1.1M18 20h3.1M-75 21h2.1M-15 21h2.1M17 21h3.1M22 21h0.1M-74 22h1.1M-14 22h1.1M16 22h0.1M19 22h1.1M-74 23h1.1M-13 23h2.1M9 23h1.1M19 23h1.1M-74 24h2.1M-19 24h0.1M-12 24h1.1M9 24h3.1M-73 25h1.1M-19 25h3.1M-12 25h2.1M8 25h4.1M-73 26h1.1M-17 26h1.1M-12 26h3.1M6 26h5.1M-73 27h1.1M-19 27h0.1M-16 27h1.1M-12 27h3.1M5 27h4.1M51 27h0.1M-72 28h1.1M-16 28h2.1M-11 28h2.1M3 28h7.1M24 28h0.1M-72 29h1.1M-15 29h3.1M-9 29h1.1M2 29h8.1M52 29h1.1M-71 30h0.1M-14 30h4.1M-8 30h0.1M2 30h8.1M12 30h0.1M14 30h5.1M30 30h1.1M34 30h0.1M36 30h1.1M51 30h1.1M-71 31h0.1M-13 31h4.1M-1 31h11.1M29 31h2.1M35 31h8.1M45 31h0.1M50 31h1.1M57 31h0.1M-71 32h0.1M-66 32h0.1M-13 32h4.1M-1 32h11.1M13 32h0.1M17 32h1.1M27 32h0.1M30 32h2.1M35 32h10.1M-67 33h1.1M-12 33h3.1M0 33h9.1M13 33h2.1M20 33h0.1M31 33h16.1M69 33h0.1M-70 34h0.1M-67 34h2.1M-12 34h4.1M-6 34h0.1M0 34h8.1M13 34h3.1M31 34h0.1M34 34h12.1M-67 35h1.1M-11 35h6.1M-3 35h0.1M1 35h7.1M12 35h4.1M22 35h1.1M37 35h10.1M-67 36h2.1M-10 36h4.1M7 36h1.1M13 36h3.1M37 36h5.1M47 36h0.1M49 36h0.1M-66 37h1.1M-9 37h3.1M13 37h1.1M16 37h0.1M32 37h0.1M38 37h4.1M47 37h1.1M-66 38h1.1M-8 38h2.1M13 38h1.1M17 38h0.1M36 38h1.1M40 38h1.1M-66 39h1.1M-5 39h2.1M-65 40h1.1M-4 40h7.1M-65 41h1.1M1 41h4.1M7 41h0.1M20 41h1.1M41 41h0.1M-64 42h0.1M10 42h0.1M41 42h1.1M-63 43h0.1M14 43h0.1M19 43h0.1M30 43h0.1M33 43h1.1M40 43h2.1M60 43h0.1M17 44h0.1M27 44h6.1M40 44h3.1M27 45h5.1M40 45h3.1M26 46h7.1M39 46h4.1M21 47h2.1M26 47h8.1M39 47h4.1M20 48h24.1M19 49h27.1M18 50h28.1M16 51h31.1M16 52h31.1M14 53h33.1M13 54h34.1M9 55h37.1M7 56h38.1M5 57h40.1M5 58h39.1M52 58h0.1M5 59h38.1M6 60h36.1M5 61h36.1M6 62h34.1M6 63h16.1M28 63h10.1M7 64h10.1M29 64h0.1M32 64h4.1M7 65h8.1M31 65h2.1M6 66h4.1M35 66h1.1M34 67h0.1'
const mint = '#58ebc9', ice = '#91c7ff', alarm = '#ff9386', warn = '#ffce7c', white = '#eff9ff', gray = '#99b8cf'
const stops = [
  ['东京', 515,174, 561,161, 518,128, 318, '询盘表单', '24 条询盘', mint],
  ['新德里', 351,194, 350,221, 399,121, 265, '首页首屏', '1 份候选稿', ice],
  ['新加坡', 420,291, 377,310, 500,271, 227, '产品详情', '3 条失效链接', alarm],
  ['迪拜', 302,187, 282,170, 333,113, 190, '产品目录', '4 个孤立页', warn],
  ['悉尼', 542,363, 576,349, 603,250, 156, '选型指南', '2 篇待审', warn],
  ['莫斯科', 340,92, 376,80, 457,42, 128, '常见问题', '1 条 FAQ 待审', ice],
]
/** 用通用文本坐标对齐访问量与落地页信息。 */
function txt(x, y, value, size=14, color=white, weight=500, anchor='start') {
  return `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}" fill="${color}">${value}</text>`
}
/** 用正射投影绘制球面上的经纬线。 */
function mesh(){
  const rad = Math.PI / 180, tilt = 24 * rad
  return Array.from({length:23}, (_, k) => {
    let path = '', pen = 'M'
    for (let v = -180; v <= 180; v += 6) {
      const a = rad * (k < 11 ? v : (k-11) * 30)
      const b = rad * (k < 11 ? (k-5)*15 : v/2)
      const x = Math.cos(b)*Math.sin(a), z = Math.cos(b)*Math.cos(a)
      if (z * Math.cos(tilt) + Math.sin(b) * Math.sin(tilt) < 0) { pen='M'; continue }
      const y = Math.sin(b)*Math.cos(tilt) - z * Math.sin(tilt)
      path += pen + Math.round(440 + 187*x) + ' ' + Math.round(220 - 187*y)
      pen = 'L'
    }
    return path
  }).join('')
}
/** 沿访问路线绘制朝主站移动的高亮流光。 */
function route(i, active) {
  const [name,x,y,tx,ty,cx,cy,,,,tone] = stops[i]
  const current = i === active, color = current ? tone : ice
  const d = `M${x} ${y}Q${cx} ${cy} 472 195`
  return `<g fill="none" stroke="${color}" stroke-linecap="round">
    <path d="${d}" stroke-width="${current?9:5}" opacity=".09"/>
    <path d="${d}" stroke-width="${current?2:1.2}" opacity="${current?1:.7}"/>
    <path d="${d}" class="geo-trail" pathLength="100" stroke="#e1fffa" stroke-width="2.5" stroke-dasharray="4 96" style="animation-delay:-${i*.37}s"/>
  </g>`
}
/** 标出六个主要来源城市与对应访问量。 */
function pin(i, active){
  const [name,x,y,tx,ty,,,,,,tone] = stops[i]
  const current = i === active, color = current ? tone : '#b5e1ff'
  return `<g>
    <path d="M${x} ${y}L${tx} ${ty}" stroke="${color}" opacity=".65"/>
    <circle cx="${x}" cy="${y}" r="${current?16:10}" fill="${color}" opacity=".18"/>
    <circle cx="${x}" cy="${y}" r="${current?10:6}" fill="none" stroke="${color}" opacity=".85"/>
    <circle cx="${x}" cy="${y}" r="${current?5:3}" fill="${color}" stroke="#0c334b"/>
    <rect x="${tx-28}" y="${ty-12}" width="56" height="24" rx="5" fill="#091f32" stroke="${color}" stroke-opacity="${current?1:.3}"/>
    ${txt(tx,ty+5,name,13,current?tone:white,600,'middle')}
  </g>`
}
/** 显示访问来源排名及询盘归因。 */
function origins(active){
  return `<g transform="translate(15 26)">
    ${txt(0,18,'近 30 天访问',15,gray,600)}
    ${txt(0,62,'1,284',35,white,650)}${txt(101,62,'次',14,gray)}
    <path d="M0 81H182" stroke="#28465c"/>
    ${stops.map(([name,,,,,,,count,,,tone],i)=>{
      const y=109+i*37,color=i===active?tone:ice
      return txt(0,y,name,14,i===active?color:white)+txt(181,y,count,14,i===active?color:white,600,'end')+
        `<rect x="54" y="${y-9}" width="88" height="6" fill="#173a50" rx="3"/>
        <rect x="54" y="${y-9}" width="${(88*count/318).toFixed(1)}" height="6" fill="${color}" rx="3" opacity="${i===active ? 1 : .68}"/>`
    }).join('')}
    <path d="M0 315H182" stroke="#28465c"/>
    <circle cx="26" cy="357" r="22" fill="none" stroke="#193f55" stroke-width="6"/>
    <path d="M26 335A22 22 0 0 1 48 357" fill="none" stroke="${mint}" stroke-width="6" stroke-linecap="round"/>
    ${txt(26,362,'25%',12,mint,650,'middle')}
    ${txt(65,352,'AI 来源询盘',13,gray)}${txt(65,377,'6 条 / 共 24 条',15,white,600)}
  </g>`
}
/** 将落地页与六个运营板块逐一对应。 */
function pages(active){
  return `<g transform="translate(679 26)">
    ${txt(8,18,'各地关注页面',15,gray,600)}
    ${stops.map(([city,,,,,,,,page,state,tone],i)=>{
      const selected = i===active
      return `<g transform="translate(0 ${32+i*60})" data-node="${i}" role="button" tabindex="0" aria-label="${city} ${page}，${state}">
        <rect width="186" height="54" rx="7" fill="${selected?tone:'#122e42'}" fill-opacity="${selected ? .11 : .43}" stroke="${selected?tone:'#244459'}" stroke-opacity="${selected ? .85 : .48}"/>
        ${txt(12,22,page,15,white,600)}${txt(171,21,city,12,gray,500,'end')}
        ${txt(12,43,state,13,tone)}${txt(171,44,'›',19,selected?tone:gray,400,'end')}
      </g>`
    }).join('')}
  </g>`
}
/** 让来源市场、访问路线、落地页和处理建议随选中板块联动。 */
module.exports = function globe(active=0) {
  return `<defs>
    <style>
      @keyframes geoTravel{to{stroke-dashoffset:-100}}
      .geo-trail{animation:geoTravel 2.8s linear infinite}
      @media(prefers-reduced-motion:reduce){.geo-trail{animation:none}}
    </style>
    <radialGradient id="geoOcean" cx=".38" cy=".32" r=".7">
      <stop stop-color="#194a68"/><stop offset=".52" stop-color="#0b2942"/>
      <stop offset=".93" stop-color="#071629"/><stop offset="1" stop-color="#174863"/>
    </radialGradient>
    <radialGradient id="geoHaze">
      <stop offset=".77" stop-color="#559edf" stop-opacity=".1"/>
      <stop offset=".846" stop-color="#1dd6ff" stop-opacity=".28"/>
      <stop offset=".92" stop-color="#2285c4" stop-opacity=".09"/>
      <stop offset="1" stop-color="#2480c4" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="geoLand" gradientUnits="userSpaceOnUse" cx="-20" cy="-30" r="100">
      <stop stop-color="#76dff9"/><stop offset=".5" stop-color="#42a4de"/><stop offset="1" stop-color="#245e86"/>
    </radialGradient>
  </defs>
  <circle cx="440" cy="220" r="220" fill="url(#geoHaze)"/>
  <circle cx="440" cy="220" r="208" stroke="#4c95be" stroke-opacity=".56" stroke-width="4" fill="none" stroke-dasharray="1 6.26"/>
  <circle cx="440" cy="220" r="199" stroke="#417296" stroke-opacity=".61" fill="none"/>
  <path d="M241 220A199 199 0 0 1 307 72M639 220A199 199 0 0 1 573 368" fill="none" stroke="${mint}" stroke-width="1.6"/>
  <circle cx="440" cy="220" r="187" stroke="#77d8ff" stroke-width="1.4" fill="url(#geoOcean)"/>
  <path d="${mesh()}" fill="none" stroke="#6acbff" stroke-width=".65" opacity=".3"/>
  <path d="${land}" transform="translate(440 220) scale(2.39)" stroke="url(#geoLand)" stroke-width=".65" fill="none" stroke-linecap="round" stroke-dasharray=".01 .99"/>
  ${stops.map((_,i)=>route(i,active)).join('')}
  ${stops.map((_,i)=>pin(i,active)).join('')}
  <path d="M472 195l44 29" stroke="${mint}"/>
  <circle cx="472" cy="195" r="22" fill="${mint}" opacity=".22"/>
  <circle cx="472" cy="195" r="13" fill="#0e463d" stroke="${mint}"/>
  <circle cx="472" cy="195" r="6" fill="${mint}" stroke="#d0fff5" stroke-width="2"/>
  <rect x="506" y="210" width="89" height="28" fill="#103d43" stroke="${mint}" rx="6"/>
  ${txt(550,229,'上海 · 主站',14,mint,600,'middle')}
  ${origins(active)}${pages(active)}`
}

