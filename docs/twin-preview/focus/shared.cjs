const mint = '#58ebc9', blue = '#83bcff', amber = '#ffcc78', red = '#ff9d8f', purple = '#b3a4ff', cyan = '#70d5fa';
const ink = '#f3f8ff', soft = '#b1c5d7', dim = '#92abbe', line = '#294356';
const tones = [blue,purple,red,cyan,amber,mint];
const roles = [
  {
    name:'站点数据看板', agent:'数据与转化监测员', icon:'chart-column', kpi:'4', unit:'条待跟进',
    facts:[['近 7 天新增','8 条'],['已联系 / 已报价','9 / 8 条']],
    work:'跟进超时的询盘', title:'1 条询盘已等待 26 小时', tag:'待跟进',
    why:'买家询问压力传感器的量程和交期。', action:'核对规格，起草回复并交给销售确认。',
    evidence:[['询盘编号','HY-1026'],['入口页面','/en/products/pressure'],['来源渠道','AI 推荐'],['等待时长','26 小时']],
    draft:'汇总量程、接口和交付要求，生成回复草稿。不会向买家发送消息。'
  },
  {
    name:'长期对话与选区改版', agent:'网页视觉设计师', icon:'palette', kpi:'1', unit:'份候选稿',
    facts:[['候选稿评分','96 分'],['移动端首屏加载','2.1 秒']],
    work:'对比首页候选稿', title:'复核移动端首屏的询价入口', tag:'待验收',
    why:'375 px 预览中，原版按钮落在首屏下方。', action:'核对新版按钮位置和表单跳转目标。',
    evidence:[['页面','/en/'],['对比版本','v2.6 → v2.7'],['按钮纵坐标','724 px → 556 px'],['预览视口','375 × 667 px']],
    draft:'生成手机端与桌面端的改版对照清单，复核询价入口和表单跳转。不会发布新版本。'
  },
  {
    name:'SEO/GEO 优化', agent:'SEO/GEO 巡检员', icon:'scan-search', kpi:'3', unit:'条失效链接',
    facts:[['技术评分','88 → 92 分'],['通过检查','7 / 8 层']],
    work:'定位产品页失效链接', title:'3 条产品资料链接返回 404', tag:'必改',
    why:'压力、温度和液位产品页的资料无法下载。', action:'核对替代文件，生成修复清单并安排复测。',
    evidence:[['压力传感器','/docs/pt-100-v1.pdf'],['温度变送器','/docs/tt-20-v1.pdf'],['液位变送器','/docs/lt-80-v1.pdf'],['检测结果','3 × HTTP 404']],
    draft:'匹配资料库中的同型号文件，建议替换为 /docs/pt-100-v2.pdf、/docs/tt-20-v2.pdf 和 /docs/lt-80-v2.pdf。逐条验证返回状态和型号，提交人工确认。'
  },
  {
    name:'网站结构优化', agent:'站内结构架构师', icon:'git-fork', kpi:'4', unit:'个孤立页',
    facts:[['站点页面','186 页'],['可达页面','182 页']],
    work:'补充分类页入口', title:'4 个页面缺少站内入口', tag:'待优化',
    why:'2 个产品页和 2 篇指南没有站内链接指向。', action:'从产品分类页和选型专题添加相关链接。',
    evidence:[['压力产品','/en/products/pt-200'],['液位产品','/en/products/lt-90'],['防护等级','/en/guides/ip68'],['接口选择','/en/guides/thread']],
    draft:'为 4 个页面选择同语言的上级目录并建议锚文本。添加后从首页重新爬取，检查可达性。'
  },
  {
    name:'文章发布', agent:'内容与 FAQ 主笔', icon:'file-text', kpi:'2', unit:'篇待审',
    facts:[['已发布文章','36 篇'],['本月新增','5 篇']],
    work:'审核传感器选型指南', title:'2 篇英文指南等待审核', tag:'待审核',
    why:'选型指南引用了产品量程和防护等级。', action:'将引用的参数逐项对照规格表。',
    evidence:[['选型指南','Pressure sensor selection'],['应用指南','Level sensing in tanks'],['待核对','量程、介质、防护等级'],['发布语言','English']],
    draft:'标记草稿中涉及规格的句子，并附上相应产品档案的出处。没有出处的数字保留待核对标记。'
  },
  {
    name:'巡检与 FAQ 飞轮', agent:'流量与爬虫守门员', icon:'refresh-cw', kpi:'1', unit:'条 FAQ 待审',
    facts:[['近 30 天抓取','418 次'],['服务端错误','0 次']],
    work:'核对买家问答草稿', title:'买家询问如何选择量程', tag:'待审核',
    why:'问答草稿来自 3 条相似的询盘。', action:'确认适用型号，并为答案附上规格表。',
    evidence:[['候选问题','压力传感器如何选量程？'],['关联合并','3 条相似询盘'],['产品系列','PT 系列'],['当前状态','尚未发布']],
    draft:'对照 PT 系列档案检查答案中的量程限制，去除买家身份信息，生成供审核的问答草稿。'
  }
];
/** 按绘图顺序生成同类元素。 */
function repeat(n,render){return Array.from({length:n},(_,i)=>render(i)).join('')}
/** 放置相对坐标下的图层。 */
function at(x,y,s){return `<g transform="translate(${x} ${y})">${s}</g>`}
/** 生成可缩放面板。 */
function rect(x,y,w,h,fill,border='none',radius=8,extra=''){return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${radius}" fill="${fill}" stroke="${border}" ${extra}/>`}
/** 绘制带文字层级的仪表标注。 */
function text(x,y,value,size=15,color=ink,weight=400,anchor='start',extra=''){return `<text x="${x}" y="${y}" fill="${color}" text-anchor="${anchor}" font-size="${size}" font-weight="${weight}" ${extra}>${value}</text>`}
/** 绘制连线和造型。 */
function path(d,stroke=line,width=1,fill='none',extra=''){return `<path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="${width}" ${extra}/>`}
/** 绘制状态点和环形标记。 */
function dot(x,y,r,fill,extra=''){return `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" ${extra}/>`}
/** 复用后台图标库的线性图标。 */
function icon(name,x,y,color=soft,size=20){
  return `<g transform="translate(${x} ${y}) scale(${size/24})" fill="none" stroke="${color}" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round">${icons[name]}</g>`
}
/** 定义可由鼠标和键盘访问的热点。 */
function hit(key,val,label,content){return `<g data-${key}="${val}" role="button" tabindex="0" aria-label="${label}">${content}</g>`}
module.exports={mint,blue,amber,red,purple,cyan,ink,soft,dim,line,tones,roles,repeat,at,rect,text,path,dot,icon,hit};
