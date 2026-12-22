# B2B 独立站转化文案与单一事实源（SSOT）深挖规范

融合 `coreyhaines31/marketingskills`（`page-cro` / `copywriting`）与 SiteForge GEO 事实核验红线。

## 1. 首屏 5 秒清晰度公式（Above-the-Fold Clarity）

B2B 采购商在 5 秒内必须看懂三件事：**你是谁、主营什么品类、具备什么硬核交付实力**。

- **反例（禁止）**：
  - `诺希集团 — HY29916`（把单个货号当集团标题）
  - `欢迎访问我们的官方网站 / Leading Innovative Solutions`（毫无信息量的空话）
- **正例模板**：
  - **鞋服供应链 (`apparel`)**：
    - ZH：`诺希集团 — 运动鞋服研发设计与海内外规模化智造供应链`
    - EN：`NUOXI Group — Integrated R&D and Multi-Base Sportswear & Footwear Manufacturing`
    - Subheadline：串联原件核验事实（如成立年份、国内智能吊挂产线 + 海外工厂年产能、国际合作客户群）。
  - **精密配件 (`components`)**：
    - ZH：`ISUN — 空气过滤器框架与空调净化配件源头制造工厂`
    - EN：`ISUN — In-House Moulding & Global Manufacturing of Air Filter Frames & HVAC Components`

## 2. 产品分类拆分法则（告别单一 `core-equipment`）

当 `products.length > 6` 时，单一分类会让导航与分类矩阵失去导购价值。按以下规则重组 `categories`：

1. 仅按原件目录和逐款证据提取真实产品系列，数量由原件决定，每个系列赋予清晰的语义英文 `slug`（仅含 `a-z0-9-`）；
2. 每个分类必须提供中英双语 `names` 与 1 句概括性 `descriptions`（列举该系列代表款式、结构或应用场景）；
3. 将每款 `product.categorySlug` 精确归入对应系列，确保不存在 `0` 产品的空分类。

同页多图须核对款号旁的实物和说明。禁止用工厂照片充当产品图，禁止把自有品牌和加工厂列作客户。无证据的字段转人工核验。

## 3. 基于现有档案推导首版买家 FAQ（零编造原则）

当上传资料没有现成 `Q&A` 段落时，允许从 `dossier.json` **已核验的事实字段**转化为买家视角问答，但必须满足：

- **每一条回答中的事实与数字都能在现有 `dossier` 中找到对应字段**，`verifiedSource` 填写该事实的原件锚点（如 `诺希集团简介_v3.0.pdf#p23, 诺希集团简介_v3.0.pdf#p26`）；
- **严禁**补充原件未记载的起订量（如擅自写“MOQ 500 件”）、交货天数（如擅自写“15 天出货”）或质保年限。
- **常见可安全转化的 4 类真实问答**：
  1. **生产基地与年产能规模**（源自 `factoryMetrics` + `highlights`）；
  2. **OEM/ODM 定制范围与研发打样能力**（源自 `highlights` 中的设计团队、模具车间、定制颜色/尺寸描述）；
  3. **核心产品线与主力款式覆盖**（源自 `categories` + 代表 `products`）；
  4. **出口服务市场与看样/询盘方式**（源自 `clientRegions` + `addresses` + `contact`）。

## 4. 双语对齐与 GEO 违禁词清单

- **双语纯净度**：
  - 英文站（`en`）所有可见字段不得残留中文字符 `[\u4e00-\u9fff]`（专有地址需音译/意译，如 `Donghai Taihe Plaza, Quanzhou, Fujian, China`）；
  - **跨语种共享数值单位（关键陷阱）**：`QuantitativeSpec`（含 `factoryMetrics` 与 `product.specs`）的 `value` 和 `unit` 为全语种共享字段，严禁写入中文量词（如 `万件`、`万㎡`、`个亿`、`人`），须在不改变原件精确数值语义与 `verifiedSource` 的前提下换算为国际通用工程计量（如 `1,000,000` + `pcs/yr`、`105,000` + `m²`、`200M+` + `CNY`、`798` + `staff`），避免英文站渲染出 `100 万件`；
  - 中文站（`zh`）描述不得整句保留未翻译的英文（国际品牌名如 `ZARA`、`MIZUNO`、材质缩写如 `ABS/PVC`、`HEPA`、`OEM/ODM` 除外）。
- **GEO 违禁夸大词（触发 `PROMOTIONAL_FLUFF_DETECTED` 扣分，严禁出现）**：
  - 英文：`world-class`, `best in the world`, `unmatched`, `revolutionary`, `cutting-edge`, `ultra-fast`, `super high precision`, `number one`, `#1`
  - 中文：`世界第一`, `行业顶尖`, `极致精工`, `无与伦比`, `绝对领先`, `超高精度`
