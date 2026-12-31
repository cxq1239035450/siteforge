/** 将金属反光、网页光影与透视基座限定在当前场景中。 */
function materials() {
  const paints = {
    Metal: ['#415768','#c0d8e5','#ffffff','#d2dfeb','#849bae','#475b73','#29394f','#4d6175','#bdcfda','#607791'],
    Collar: ['#223a50','#9bb6c9','#eaf6fc','#a9bed1','#698498','#1b2e43','#667d91','#31465a'],
    Black: ['#101e2c','#394d60','#0d2033','#031121','#213c50','#030d1d'],
    Hero: ['#092748','#0a3458','#0c4772','#092b50'],
    Edge: ['#123253','#56d8f1','#acfbfa','#4a9adc','#193b5a'],
    Haze: ['#0a304b','#1f8fb4','#0a304b'],
  };
  return `<defs>
    ${Object.entries(paints).map(([name, colors]) => `<linearGradient id="site${name}">${colors.map((color,i)=>`<stop offset="${i/(colors.length-1)}" stop-color="${color}"/>`).join('')}</linearGradient>`).join('')}
    <radialGradient id="siteAura"><stop stop-color="#46ccfb" stop-opacity=".56"/><stop offset="1" stop-color="#2381d5" stop-opacity="0"/></radialGradient>
    <linearGradient id="siteProjection" x2="0" y2="100%"><stop stop-color="#2dccff" stop-opacity="0"/><stop offset="1" stop-color="#44e6ff" stop-opacity=".36"/></linearGradient>
    <pattern id="siteGrid" width="16" height="16" patternUnits="userSpaceOnUse"><path d="M0 16V0H16" fill="none" stroke="#7fe7fc" stroke-opacity=".16"/></pattern>
    <clipPath id="siteHeroCrop"><rect x="183" y="94" width="514" height="158"/></clipPath>
  </defs>`;
}

/** 用不同表面、六棱扳手位和螺纹表现压力变送器的各段。 */
function transducer() {
  return `<g stroke-linejoin="round" stroke-width=".6" stroke="#182d40">
    <rect x="-14" y="-108" width="28" height="25" rx="2" fill="url(#siteCollar)"/>
    ${Array.from({length:7},(_,i)=>`<path d="M-14 ${-105+i*3}l28 -1" stroke="#1c3244" stroke-width="1.2"/>`).join('')}
    <ellipse cy="-107" rx="13" ry="3.5" fill="#10263a" stroke="#b0c9d5" stroke-width="2"/>
    <path d="M-16 -87h32v10l7 6v14h-46v-14l7-6Z" fill="url(#siteBlack)"/>
    <rect x="-22" y="-73" width="44" height="6" rx="1" fill="url(#siteCollar)"/>
    <rect x="-27" y="-64" width="54" height="11" rx="3" fill="url(#siteMetal)"/>
    <rect x="-28" y="-57" width="56" height="8" rx="2" fill="#1674a6"/>
    <path d="M-26 -55h50" stroke="#5dc9e6"/>
    <rect x="-31" y="-51" width="62" height="90" rx="5" fill="url(#siteMetal)"/>
    <path d="M-29 -46h58M-29 33h58" stroke="#38556a"/>
    <path d="M-29 -45h57M-29 34h57" stroke="#edfbff"/>
    <rect x="-25" y="-34" width="44" height="53" rx="2" fill="#eef6fa" opacity=".87"/>
    <path d="M-22 -29h38v8h-38Z" fill="#134f75" stroke="none"/>
    <path d="M-19 -25h21m3 0h7" stroke="#ebfaff" stroke-width="2"/>
    <path d="M-20 -17h25m-25 4h31m-31 4h19m-19 4h24" stroke-width="1"/>
    ${Array.from({length:17},(_,i)=>`<path d="M${-19+i*1.9} 1v12" stroke-width="${i%3===0?1.5:.7}"/>`).join('')}
    <rect x="-28" y="38" width="56" height="7" rx="2" fill="url(#siteCollar)"/>
    <path d="M-33 48l8-4h50l8 4v17l-9 4h-48l-9-4Z" fill="url(#siteMetal)"/>
    <path d="M-32 49l13-2v18l-13-1Z" fill="#a3b3be"/><path d="M-19 47h31v18h-31Z" fill="#eef4f5"/>
    <path d="M12 47l20 2v15l-20 1Z" fill="#516a80"/>
    <rect x="-19" y="69" width="38" height="39" rx="3" fill="url(#siteMetal)"/>
    <rect x="-20" y="72" width="40" height="5" rx="2" fill="#0e2234"/>
    ${Array.from({length:9},(_,i)=>`<path d="M-20 ${82+i*3}l40-2" stroke="#22374e" stroke-width="1.5"/><path d="M-19 ${83+i*3}l38-2" stroke="#dce4eb"/>`).join('')}
  </g>`;
}

/** 绘制数字底座和从底座投射的网站窗口。 */
function dock() {
  return `<ellipse cx="440" cy="373" rx="364" ry="59" fill="url(#siteAura)" opacity=".57"/>
    <path d="M139 395l57-36H684l57 36v7l-11 5H150l-11-5Z" fill="#0b2035" stroke="#285775"/>
    <path d="M139 395l57-36H684l57 36-10 4H149Z" fill="#0d3351" stroke="url(#siteEdge)"/>
    <path d="M159 392l47-28H674l47 28Z" fill="url(#siteHaze)" stroke="#5edcfc" stroke-opacity=".56"/>
    <path d="M201 376H679M181 386H699" stroke="#b7faff" stroke-opacity=".31"/>
    ${Array.from({length:17},(_,i)=>`<path d="M${206+i*29.25} 364L${159+i*35.125} 392" stroke="#c8ffff" stroke-opacity=".23"/>`).join('')}
    <path d="M179 296H701V381H179Z" fill="url(#siteProjection)"/>
    <path d="M187 382H693M361 401H519" fill="none" stroke="url(#siteEdge)" stroke-width="3"/>
    <path d="M184 25h512q8 0 8 8v326q0 7-8 7H184q-8 0-8-7V33q0-8 8-8Z" fill="#1f506b" stroke="url(#siteEdge)"/>
    <rect x="182" y="29" width="516" height="332" rx="5" stroke="#4181a0" fill="#112f47"/>
    <g fill="#81a8bf"><circle cx="198" cy="42" r="3"/><circle cx="209" cy="42" r="3"/><circle cx="220" cy="42" r="3"/></g>
    <path d="M673 38h10v8h-10Z" fill="none" stroke="#90c1d8"/>
    <text x="440" y="46" text-anchor="middle" font-size="12" fill="#a0c3d5">huanyu-sensing　/　首页</text>`;
}

/** 官网首屏用同一套产品绘制代码呈现主图与产品卡片。 */
function homepage() {
  const cards = [
    ['产品中心','压力变送器',`<g transform="translate(325 310) rotate(23) scale(.31)">${transducer()}</g>`],
    ['选型指南','如何选择量程',`<g transform="translate(466 283) rotate(8 20 23)"><rect x="6" y="-4" width="37" height="49" rx="3" fill="#b0c9e1"/><rect width="36" height="49" rx="2" fill="white" stroke="#81aac7"/><path d="M5 6h26v12H5Z" fill="#1e5f8d"/><path d="M6 26h23M6 31h21M6 36h15" stroke="#7394b6" stroke-width="2"/></g>`],
    ['常见问题','安装与调试',`<g transform="translate(628 289)"><path d="M2 8h37v28H21l-9 8v-8H2Z" fill="#b0cce1"/><path d="M-4 0H31V26H8l-8 7v-7h-4Z" fill="#236d9d"/><path d="M3 9h21M3 15h15" stroke="#d6faff" stroke-width="2"/></g>`],
  ];
  return `<rect x="183" y="55" width="514" height="300" rx="3" fill="#e8f0f6"/>
    <rect x="183" y="55" width="514" height="39" fill="#f9fcfe"/>
    <path d="M201 82V66h5v6h9v-6h5v16h-5v-6h-9v6Z" fill="#107ba3"/>
    <text x="227" y="80" font-size="15" font-weight="800" fill="#0d3a5a">环宇传感</text>
    ${['首页','产品中心','解决方案','技术支持','关于我们'].map((s,i)=>`<text x="${355+i*67}" y="79" fill="${i?'#274960':'#00749c'}" font-size="12">${s}</text>`).join('')}
    <path d="M355 89h25" stroke="#137ca1" stroke-width="2"/>
    <g clip-path="url(#siteHeroCrop)">
      <rect x="183" y="94" width="514" height="158" fill="url(#siteHero)"/>
      <ellipse cx="559" cy="173" rx="162" ry="160" fill="url(#siteAura)"/>
      <path d="M400 94h300v158H400Z" fill="url(#siteGrid)"/>
      <g fill="none" stroke="#92ddff" stroke-opacity=".43">
        <circle cx="557" cy="172" r="85"/><circle cx="557" cy="172" r="76" stroke-dasharray="1 5" stroke-width="4"/>
        <circle cx="557" cy="172" r="54" stroke-dasharray="32 5 2 5"/>
        <path d="M423 172h270M557 94v158M472 159v26m170-26v26"/>
      </g>
      <g transform="translate(557 173) rotate(36) scale(.79)">${transducer()}</g>
      <text x="223" y="126" font-size="12" fill="#74e2fa" letter-spacing="2">工业自动化系列</text>
      <text x="221" y="162" font-size="27" fill="#f1fbff" font-weight="700">工业压力变送器</text>
      <text x="223" y="185" font-size="13" fill="#bad7e7">适用于管道、储罐与过程控制</text>
      <rect x="223" y="203" width="106" height="31" rx="4" fill="#68e8db"/>
      <text x="276" y="224" font-size="13" text-anchor="middle" font-weight="650" fill="#12364c">获取报价　→</text>
    </g>
    ${cards.map(([title,sub,art],i)=>`<rect x="${194+i*167}" y="263" width="158" height="82" rx="5" fill="#fff"/>
      <text x="${207+i*167}" y="291" font-weight="650" font-size="14" fill="#133959">${title}</text>
      <text x="${207+i*167}" y="311" font-size="12" fill="#46677f">${sub}</text>
      <path d="M${207+i*167} 328h16l-5-4m5 4-5 4" fill="none" stroke="#1976a3" stroke-width="1.5"/>${art}`).join('')}`;
}

/** 引线避开正文，热点与两侧的工作区按固定顺序联动。 */
function pins(active) {
  const points = [
    ['报价入口','24 条询盘','#91c7ff',193,223,218,'M142 193H160L184 218H223'],
    ['首屏改版','1 份候选','#bcaeff',72,208,121,'M142 72H158V105L175 121H208'],
    ['产品链接','3 条失效','#ff9386',322,224,328,'M142 322H168L182 328H224'],
    ['站内导航','4 页孤岛','#72dbee',72,683,75,'M738 72H709L699 75H683'],
    ['选型指南','2 篇待审','#ffce7c',193,504,271,'M738 193H720V233L697 257H518L504 271'],
    ['FAQ 草案','1 条待审','#58ebc9',322,672,329,'M738 322H705L694 329H672'],
  ];
  return points.map(([title,metric,color,y,x0,y0,d],i)=>{
    const current = active===i, x = i<3 ? 7 : 738;
    return `<g data-node="${i}" role="button" tabindex="0" aria-label="${title}，${metric}" style="cursor:pointer">
      <path d="${d}" stroke="#061b2e" stroke-width="4" fill="none" opacity=".46"/>
      <path d="${d}" stroke="${color}" stroke-width="${current?2:1.4}" fill="none" opacity="${current?1:.82}"/>
      <circle cx="${x0}" cy="${y0}" r="${current?13:8}" fill="${color}" fill-opacity=".23" stroke="${color}" stroke-width="1"/>
      <circle cx="${x0}" cy="${y0}" r="${current?6:4.5}" fill="${color}" stroke="#123146" stroke-width="2"/>
      <rect x="${x}" y="${y-32}" width="135" height="64" rx="8" fill="#0e2539" stroke="${current?color:'#2c4a62'}"/>
      ${current?`<rect x="${x+1}" y="${y-31}" width="133" height="62" rx="7" fill="${color}" opacity=".09"/>`:''}
      <circle cx="${x+16}" cy="${y-13}" r="3" fill="${color}"/>
      <text x="${x+26}" y="${y-8}" font-size="13" fill="#c4d9e7">${title}</text>
      <text x="${x+13}" y="${y+18}" font-size="19" fill="${color}" font-weight="650">${metric}</text>
    </g>`;
  }).join('');
}

/** 返回工业站点数字孪生场景，默认定位 SEO 巡检发现的失效链接。 */
module.exports = function site(active=2) {
  return materials()+dock()+homepage()+pins(active);
};
