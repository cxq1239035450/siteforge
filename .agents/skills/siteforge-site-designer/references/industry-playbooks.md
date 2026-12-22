# SiteForge 行业视觉预设与反模板美学手册 (Design Intelligence)

参考 `anthropics/skills/frontend-design` 与 `ui-ux-pro-max-skill` 设计令牌体系整理。所有预设的 `primaryColor` 与 `accentColor` 均已满足白底 WCAG AA 对比度（>= 4.5:1），可通过 `scripts/apply-theme-preset.ts` 一键写入 `blueprint.json`。

## 1. 八大 B2B 行业美学预设库

| 预设 ID (`presetId`) | 行业标记 (`industry`) | 美学定位与适用客群 | 主色 / 强调色 / 浅底色 / 文字色 | 标题字体 / 正文字体 | 版式组合 (`header` / `hero` / `radius` / `cards`) |
| --- | --- | --- | --- | --- | --- |
| `athletic-craft` | `apparel` | **现代运动鞋服供应链**：高对比炭黑配暖赤陶橙，充满动感与产品画廊张力（运动鞋、球衣、瑜伽健身服 OEM/ODM） | `#18181B` / `#C2410C` / `#FAF7F4` / `#1C1917` | `Plus Jakarta Sans` / `Inter` | `dark` / `split` / `round` / `elevated` |
| `editorial-apparel` | `apparel` | **质感时装与纺织工坊**：深墨绿配古铜棕与暖米底，衬线标题传递面料工艺与高级定制感（梭织外套、时装、家纺） | `#1C2A24` / `#854D0E` / `#FBF9F5` / `#1F2421` | `Playfair Display` / `Source Sans 3` | `light` / `split` / `soft` / `bordered` |
| `cleanroom-hvac` | `components` | **洁净过滤与流体环境**：深海蓝配洁净青蓝，利落描边卡片凸显尺寸公差与洁净室专业度（过滤器、滤框、环保耗材） | `#0F2942` / `#0369A1` / `#F3F8FC` / `#0F172A` | `Space Grotesk` / `Inter` | `dark` / `split` / `soft` / `bordered` |
| `precision-cnc` | `industrial` | **重工机械与自动化产线**：钢铁深蓝配工业琥珀棕红、直角硬朗边框，强化工程严谨感（数控机床、机器人打磨、冲压） | `#0F172A` / `#B45309` / `#F6F8FA` / `#0F172A` | `Space Grotesk` / `IBM Plex Sans` | `dark` / `split` / `sharp` / `bordered` |
| `laser-photonics` | `industrial` | **激光光电与半导体装备**：深曜石蓝配高能钴蓝通栏首屏，科技感强（激光切割/焊接、视觉检测、精密仪器） | `#0B132B` / `#1D4ED8` / `#F4F7FB` / `#0F172A` | `Sora` / `Inter` | `brand` / `banner` / `soft` / `elevated` |
| `mould-plastics` | `components` | **精密模具与注塑五金**：石墨灰蓝配工业翠绿，突出模具开发与多规格矩阵（注塑件、汽车配件、连接器、阀门） | `#1E293B` / `#047857` / `#F4F7F6` / `#1E293B` | `DM Sans` / `Inter` | `dark` / `split` / `soft` / `bordered` |
| `green-energy` | `general` | **新能源与新材料科技**：森林深绿配青碧强调色，圆润现代（储能组件、光伏支架、环保包装、化工新材） | `#063729` / `#0F766E` / `#F2F9F7` / `#0F2922` | `Plus Jakarta Sans` / `Inter` | `light` / `split` / `round` / `elevated` |
| `global-supply` | `general` | **国际工贸与综合制造**：稳重海军蓝配勃艮第酒红，经典跨国企业门户气质（综合外贸集团、多品类代工） | `#172554` / `#9F1239` / `#F8F9FC` / `#1E293B` | `Merriweather` / `Inter` | `dark` / `split` / `soft` / `elevated` |

## 2. 视觉节奏与空间构图准则

1. **避免同构卡片疲劳**：
   - 首屏（`HeroMetricsBlock`）：使用大图或右侧能力聚光面板形成 **1.15 : 0.85** 黄金非对称分栏，底部指标严格控制在 **3–4 张**；
   - 信任带（`BrandLogoWallBlock`）：紧凑浅色底横带，承接首屏视线，快速建立规模背书；
   - 核心优势（`FeatureHighlightsBlock`）：带语义矢量图标与 `01–06` 等宽序号徽章，不超过 6 张（更多细节留给 `/about` 页）；
   - 产品展示（`ProductShowcaseGridBlock`）：Subgrid 四轨对齐，4:3 统一画幅图片或几何网格封面，底部附 2–3 条关键规格胶囊；
   - 工厂与流程（`FactoryProofGalleryBlock` + `ProcessTimelineBlock`）：左企业方法论与 KPI 矩阵、右全球基地地址卡，上方配 16:10 车间实景拼图。
2. **Web Interface Guidelines 细节核对**：
   - 所有计量数字与表格参数启用 `font-variant-numeric: tabular-nums`；
   - 数值与单位之间保留一个空格（如 `100 万件`、`25 mm`，百分号 `50%` 除外）；
   - 按钮文案必须指明具体业务动作（如「预约看样打版与定制报价」「申请样品寄送」），禁止使用模糊的「点击这里」「提交」。
