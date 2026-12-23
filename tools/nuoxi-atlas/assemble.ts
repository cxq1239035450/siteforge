import { strict as assert } from "node:assert";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { EnterpriseDossierSchema, type ProductEntity } from "../../packages/contracts/src/index.js";

const target = fileURLToPath(new URL("../../workspaces/nuoxi-atlas/dossier/", import.meta.url));
const file = "诺希集团简介_v3.0.pdf";
const source = (page: number) => file + "#p" + page;
const bi = (zh: string, en: string) => ({zh, en});
type Asset = {file:string; width:number; height:number; sha256:string; verifiedSource:string};
const assets: {documents:Record<string,string>; images:Record<string,Asset>} =
  JSON.parse(readFileSync(join(target,"raw/assets.json"),"utf8"));

/** 检查每份原件与图片都来自同一版提取清单。 */
function verify(path: string, expected: string) {
  assert.equal(createHash("sha256").update(readFileSync(join(target, "raw", path))).digest("hex"), expected, path);
}
for (const [name,hash] of Object.entries(assets.documents)) verify("materials/"+name,hash);
for (const img of Object.values(assets.images)) verify("media/"+img.file,img.sha256);

/** 保留图像资源引用与原始像素。 */
function image(name:string, zh:string, en:string) {
  const {file: filename, verifiedSource, width, height} = assets.images[name];
  return {path:"/media/"+filename,verifiedSource,width,height,alt:bi(zh,en),isHero:false};
}

const categories = [
  ["football","足球队服","Football","比赛、训练和场边保暖款，逐件查看正面和背面。","View each match, training and sideline style from the front and back."],
  ["padded-jackets","短款棉衣","Padded jackets","对比棒球领、立领和连帽款的袖片、绗缝与门襟。","Compare quilt patterns, front openings and sleeves across bomber, high-neck and hooded cuts."],
  ["vests","马甲","Vests","从绗缝到绒面，用无袖版型搭配不同内层。","Select a sleeveless layer by its collar, texture and pocket placement."],
  ["long-coats","长款棉衣","Long coats","比较覆盖长度、口袋开法和胸前装饰。","Compare the hems, pocket shapes and front details on long outer layers."],
  ["fleece","摇粒与开衫","Fleece and layers","从颗粒绒面到连帽开衫，按衣领与轮廓挑选。","Explore textured and hooded layers by neckline and silhouette."],
  ["sweatshirts","卫衣","Sweatshirts","选择套头或拉链版型，再看袖片和帽口细节。","Choose a pullover or zip front and compare the hood and sleeve treatments."],
  ["lifestyle","运动休闲","Casualwear","从运动翻领衫到浅色短袖叠穿。","Explore sporty collars, colour options and summer layering."],
  ["kidswear","童装","Kidswear","局部图展示针织纹理、袖口和帽沿。","Inspect cable patterns, gathered cuffs and hood edges in close-up."],
  ["training","瑜伽健身","Activewear","从女士瑜伽紧身衣裤到男士训练短裤。","Explore women’s yoga separates and men’s training shorts."],
  ["footwear","运动鞋与童鞋","Footwear","浏览飞织鞋、专业跑鞋、休闲运动鞋与童鞋范围。","Review knit shoes, technical running shoes, lifestyle trainers and children’s footwear."],
].map(([slug,z,e,a,b])=>({slug,names:bi(z,e),descriptions:bi(a,b)}));

const series:Record<string,[string,string]> = {
  "casual-polos":["lifestyle","sports"], "light-layers":["lifestyle","looks"],
  "cable-knits":["kidswear","knit"], "junior-jacket":["kidswear","junior"],
  "quarter-zip":["kidswear","hoodies"], activewear:["training","active"],
  "knit-and-running":["footwear","shoe"]
};
const categoryByPage:Record<number,string> = {
  2:"football",15:"vests",16:"vests",17:"fleece",18:"padded-jackets",19:"padded-jackets",20:"sweatshirts",21:"long-coats"
};
const entries = readFileSync(new URL("./styles.psv",import.meta.url),"utf8").trim().split(/\r?\n/).map(line=>{
  const cells = line.split("|");
  assert.equal(cells.length,9,line);
  const [id,z,e,body,cut,qzh,qen,azh,aen] = cells;
  const slug=id.toLowerCase(), sku=series[id]?undefined:id;
  const media=image(series[id]?.[1]??slug,z+ (sku && !id.startsWith("HY66")?"正反面":"款式参考"),
    e + (sku && !id.startsWith("HY66")?" front and back":" style reference"));
  const ref=media.verifiedSource;
  const page=Number(ref.match(/#p(\d+)/)?.[1]);
  const cat=sku?categoryByPage[page]:series[id][0];
  return {slug,sku,z,e,body,cut,qzh,qen,azh,aen,cat,media,ref,page};
});
type Entry=(typeof entries)[number];
const pairs:Record<string,string> = {
  HY29916:"3125FL0010-M","3125FL0010-M":"3156FL0373",HY29806:"3136FL4162",
  "3136FL4162":"HY29806",HY30206:"HY29916",HY30307:"HY30206","3156FL0373":"3136FL4162"
};

/** 同页对照款锚定两份原图，单列系列则解释目录范围。 */
function related(item:Entry) {
  const {page,cat,slug,sku,ref,body,cut}=item;
  if (cat==="training") return {
    question:bi("女式瑜伽服和健身服分别有哪些？","Which pieces are listed for yoga and gym use?"),
    answer:bi("瑜伽系列列出紧身裤和紧身上衣，运动文胸、健身衣和健身裤也在目录内。","The range lists yoga leggings and fitted tops alongside sports bras, gym tops and training pants."),verifiedSource:ref};
  if (cat==="footwear") return {
    question:bi("飞织与跑步两个方向如何选款？","How do I specify a knit or running shoe?"),
    answer:bi("飞织鞋和专业跑鞋在男女款中分别列出。询样时请说明需要的鞋面类型和跑步场景。","The range lists knit footwear and specialist running shoes separately for women and men. Specify both the upper and the running conditions when enquiring."),verifiedSource:ref};
  const peers=entries.filter(p=>p.cat===cat && (page<15 || p.page===page));
  const i=peers.indexOf(item);
  const other=sku && pairs[sku]?peers.find(p=>p.sku===pairs[sku])!:peers[(i+1)%peers.length];
  assert.ok(other && other.slug!==slug,slug);
  const z=sku??item.z, e=sku??item.e, z2=other.sku??other.z, e2=other.sku??other.e;
  return {question:bi(z+" 与 "+z2+" 如何区分？","How does "+e+" compare with "+e2+"?"),
    answer:bi(z+" 的特点是"+body+"。"+z2+" 的特点是"+other.body+"。",
      e+" — "+cut+". "+e2+" — "+other.cut+"."),
    verifiedSource:ref+" + "+other.ref};
}

/** 使用图片可见结构编写选样资料，保留缺失的物理参数供人工核对。 */
function toProduct(item:Entry):ProductEntity {
  const {slug,sku,z,e,body,cut,qzh,qen,azh,aen,cat,media,ref}=item;
  const label=sku?sku+" ":"";
  const category=categories.find(c=>c.slug===cat)!;
  return {slug,sku,categorySlug:cat,verifiedSource:ref,names:bi(z,e),
    summaries:bi(label+z+"。"+body+"。", label+e+". "+cut+"."),
    attributes:[
      {key:"collection",label:bi("系列","Collection"),value:category.names,verifiedSource:ref},
      {key:"shape",label:bi(sku?"款式特征":"选型范围",sku?"Style notes":"Range"),value:bi(body,cut),verifiedSource:ref},
      {key:"detail",label:bi("细节参考","Detail"),value:bi(azh,aen),verifiedSource:ref}
    ],
    mediaAssets:[media],applications:[],specs:[],
    reviewNote:sku?"请对照画册核验款图与描述，并补录原厂规格和图片使用授权。":"系列示意，需人工核对实际可供应款式、规格及图片使用授权。",
    faqs:[{question:bi(label+qzh+"？",label+(sku?"· ":"")+qen+"?"),answer:bi(azh+"。",aen+"."),verifiedSource:ref},related(item)]
  };
}
const products=entries.map(toProduct);
assert.equal(products.length,51);
assert.equal(new Set(products.map(p=>p.slug)).size,51);
assert.equal(new Set(products.filter(p=>p.sku).map(p=>p.sku)).size,44);
for(const c of categories) assert.ok(products.some(p=>p.categorySlug===c.slug));
const dossier=EnterpriseDossierSchema.parse({
  tenantId:"nuoxi-atlas",industry:"apparel",brandName:bi("诺希集团","Kyle Hope Group"),
  legalName:"晋江诺希科技发展有限公司",foundedYear:2010,domain:"https://nuoxi-atlas.test",
  locales:["zh","en"],defaultLocale:"zh",customHostnames:[],
  heroMedia:{...image("city","诺希集团画册封面上的城市暮色","City skyline at dusk from the Kyle Hope Group cover"),isHero:true},
  factoryMedia:[
    image("shishi","石狮吊挂生产车间","Overhead lines in Shishi"),
    image("sample","石狮园区样品间","Shishi garment sample room"),
    image("digital","石狮数码印花设备","Digital printing equipment in Shishi"),
    image("dhaka","达卡成衣生产线","Garment production line in Dhaka"),
    image("embroidery","达卡绣花设备","Embroidery machines in Dhaka"),
    image("knitting","达卡针织车间外景","Exterior of the knitwear workshop in Dhaka"),
  ],
  valueProposition:{
    headline:bi("运动鞋服研发与制造","Sportswear and footwear development"),
    subheadline:bi("诺希集团总部位于泉州，在福建石狮与孟加拉国达卡生产服装，涵盖足球队服、日常休闲装和冬季外套。","Based in Quanzhou, Kyle Hope Group makes team kits, casualwear and outerwear in Shishi, China and Dhaka, Bangladesh.")
  },
  companyProfile:{
    summary:bi("诺希集团于 2010 年在泉州成立，总部位于东海泰禾广场。集团旗下有泉州浩崖贸易有限公司、晋江诺希科技发展有限公司及晋江玮邦鞋业有限公司。2011 年在西滨设厂，2019 年投资孟加拉国工厂，2021 年组建设计研发团队。",
      "Kyle Hope Group began in Quanzhou in 2010 and is headquartered at Donghai Taihe Plaza. The group includes Quanzhou Haoya Trading, Jinjiang Nuoxi Technology Development and Jinjiang Weibang Footwear. It opened a Xibin factory in 2011, invested in Bangladesh in 2019 and formed a design and development team in 2021."),
    verifiedSource:source(5)
  },
  highlights:[
    {title:bi("泉州 · 设计与业务","Quanzhou · Design and trade"),
      description:bi("集团在泉州协调设计研发与贸易业务，2025 年出口与内销各占销售额的一半。","Quanzhou brings together design and trade. In 2025, domestic sales and exports each accounted for half of group sales."),verifiedSource:source(5)+" + "+source(7)},
    {title:bi("石狮 · 看样与验厂","Shishi · Samples and factory visits"),
      description:bi("石狮工厂位于准者体育产业园三楼，约 300 名员工使用近千台设备。来访采购人员可在园区看样并参观生产车间。","Around 300 people work with nearly 1,000 machines on the third floor of Rigorer Sports Industrial Park. Buyers can inspect samples and tour the production floor in one visit."),verifiedSource:source(23)},
    {title:bi("达卡 · 针织与梭织","Dhaka · Knits and wovens"),
      description:bi("达卡工厂有两栋生产车间和独立的印绣花、水洗车间。3,000 多名员工生产梭织棉衣、夹克、牛仔裤和针织卫衣。","The Dhaka site employs more than 3,000 people. Two production buildings and separate print, embroidery and washing facilities support padded coats, jackets, jeans and knitted sweatshirts."),verifiedSource:source(26)},
    {title:bi("2013–2018 · 欧美市场","2013–2018 · Europe and the Americas"),
      description:bi("拓展欧美市场期间，集团曾与 PRIMARK、ZARA、POLO SPORT 和 MIZUNO 合作。","The group worked with PRIMARK, ZARA, POLO SPORT and MIZUNO during its expansion into Europe and the Americas."),verifiedSource:source(5)}
  ],
  // 合作历史只在有年份的段落中展示，防止通用品牌墙暗示当前合作。
  partnerBrands:[],
  processSteps:[
    {title:bi("挑选面辅料","Select materials"),description:bi("石狮园区聚集面辅料资源，选样时可以一并讨论面料、拉链和饰边。","Fabric and trim suppliers in the Shishi park make it possible to discuss fabrics, zips and edging together."),verifiedSource:source(23)},
    {title:bi("对照样衣","Review samples"),description:bi("在石狮样品间对照款号与样衣，记录需要核对的尺码、版型和配色。","Compare a style number with a garment in the Shishi sample room. Note the measurements, cut and colours to check."),verifiedSource:source(24)},
    {title:bi("核对图案工艺","Review graphics"),description:bi("石狮有数码印花设备，达卡有独立印绣花车间。选工艺时可标明图案尺寸和位置。","Shishi has digital printing equipment and Dhaka has dedicated printing and embroidery facilities. Specify the dimensions and placement of each graphic."),verifiedSource:source(24)+" + "+source(26)},
    {title:bi("讨论生产条件","Discuss production"),description:bi("石狮采用智能吊挂生产线，达卡设有独立水洗车间。按款式和后处理需求讨论生产地点。","Shishi uses overhead hanger lines and Dhaka has a separate washing workshop. Discuss the production site with the style and finishing requirements in mind."),verifiedSource:source(23)+" + "+source(26)}
  ],
  trustSignals:{
    certifications:[],clientRegions:[],
    factoryMetrics:[
      {key:"shishi-lines",label:bi("石狮智能吊挂线（条）","Overhead lines in Shishi"),value:"5",verifiedSource:source(23)},
      {key:"shishi-volume",label:bi("石狮年产量（件）","Garments per year in Shishi"),value:"1,000,000",verifiedSource:source(23)},
      {key:"dhaka-people",label:bi("达卡工厂员工（人）","Employees in Dhaka"),value:"3,000+",verifiedSource:source(26)},
      {key:"dhaka-volume",label:bi("达卡年产量（件）","Garments per year in Dhaka"),value:"5,000,000+",verifiedSource:source(26)}
    ]
  },
  contact:{email:"Cheryl@kylehope.cn",phone:"",verifiedSource:source(29)+" + "+source(24),addresses:[
    {label:"Shishi",countryCode:"CN",fullAddress:bi("福建省石狮市准者体育产业园三楼","3F, Rigorer Sports Industrial Park, Shishi, Fujian, China")}
  ]},
  categories,products
});
if (process.argv.includes("--check")) {
  const existing = EnterpriseDossierSchema.parse(JSON.parse(readFileSync(join(target,"dossier.json"),"utf8")));
  assert.deepEqual(existing.products.map(p=>[p.slug,p.sku,p.mediaAssets,p.verifiedSource]),products.map(p=>[p.slug,p.sku,p.mediaAssets,p.verifiedSource]));
  for (const p of existing.products) {
    assert.ok(p.faqs.length>=2 && p.faqs.every(f=>f.verifiedSource), p.slug);
    for (const lang of ["zh","en"]) {
      assert.equal(new Set(p.faqs.map(f=>f.question[lang])).size,p.faqs.length,p.slug);
      assert.equal(new Set(p.faqs.map(f=>f.answer[lang])).size,p.faqs.length,p.slug);
    }
  }
} else {
  writeFileSync(join(target,"dossier.json"),JSON.stringify(dossier,null,2)+"\n","utf8");
}
console.log(dossier.tenantId,dossier.categories.length,"collections,",products.length,"entries,",products.filter(p=>p.sku).length,"styles");
