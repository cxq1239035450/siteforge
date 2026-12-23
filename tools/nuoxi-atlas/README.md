# 诺希集团原件提取与编档

原始输入取自项目上传的两本画册。在开始制作第三个站点时，5 个上传目录和 3 个既有工作区共有 16 个 PDF 副本，按内容哈希去重为 2 份。仅从这些原件提取文本和图像，已知版本记录在 `extract.py` 与 `workspaces/nuoxi-atlas/dossier/raw/assets.json`。提取件、款号和原件的对应关系待独立人工复核。

实验室复测采用 `node tools/verify-lighthouse.mjs --standalone --tenant <站点标识> --port <端口> --out output-sites/nuoxi-atlas-review/run1`。使用可从 NODE_PATH 解析的 lighthouse 12.8.2 和 playwright-core。每轮轮换顺序，依次写入 run1、run2 和 run3。报告脚本对三个站点的每个指标取三轮中位数。

## 复现

在仓库根目录运行。提取环境使用 Python 3.12、pypdf 6.10.0、pypdfium2 5.14.0 和 Pillow 13.0.0。生成档案时需要当前仓库的 Node 依赖。两步均在本地运行，无网络请求。

```powershell
python tools/nuoxi-atlas/extract.py
node --import tsx tools/nuoxi-atlas/assemble.ts
```

第一步默认从 `workspaces/nuoxi-preview/dossier/raw/materials` 读取两份原件，也可将含同一版本 PDF 的目录作为首个参数。只读取原件。第二步根据 `styles.psv` 和媒体索引生成初始 `dossier.json`，会替换该档案中后续增补的内容。只读核对现有档案与媒体可执行以下命令。

```powershell
node --import tsx tools/nuoxi-atlas/assemble.ts --check
```

## 页码和选材说明

完整生成站点前，先完成编档，并为当前进程配置 Codex CLI。执行 `node --env-file=apps/platform/.env.local --import tsx tools/nuoxi-atlas/provision.mjs`。此入口仅在没有编译站点的工作区运行，默认使用匿名规划和复审。若本地有同条件的 `output-sites/nuoxi-atlas-review/apparel-plan.json` 则复用规划回执。两次调用记录见 `dossier/artifacts/storefront-plan.json`。重复运行脚本不会覆盖已编译站点。

三份生产构建的本机验收使用 3211、3212、3213 端口，依次对应 nuoxi-preview、nuoxi-group、nuoxi-atlas。对三个工程分别运行 `node tools/verify-storefront.mjs --standalone --tenant <站点标识> --product hy29916 --port <端口> --out output-sites/nuoxi-atlas-review`。只给第三站加 `--save`，保留前两个站点已有的浏览器记录。运行 `node --import tsx tools/nuoxi-atlas/compare.mjs` 校验快照并按两种规则复算。三份 Lighthouse 摘要齐全时生成 `output-sites/nuoxi-atlas-review/compare.html`。浏览器验收和指标在本机进行，未接入正式域名或邮件投递。

| 资料 | 信息与使用范围 |
| --- | --- |
| 集团简介 1–4 页 | 城市封面与标识。城市景观不代表集团自有楼宇。其余为价值观和目录。 |
| 5–7 页 | 旗下三家企业、发展年份、历史合作和 2025 年销售构成。只在对应年份列举合作案例。 |
| 8–13 页 | 品类范围、休闲造型及儿童针织和夹克图组。第 8 页的瑜伽裤与运动鞋原图带蒙版。无印刷款号的图仅作系列参考。 |
| 14 页 | 运动鞋标题与上衣照片冲突，不用作鞋类证据。 |
| 15–21 页 | 逐页定位 37 个款号。图框表中的坐标来自拼版原图，按页内位置渲染各款照片。 |
| 22–26 页 | 石狮和达卡车间、生产线和人员规模分开标注。第 25 页为组织结构，不展示员工个人信息。 |
| 27–29 页 | 历史授权书和品牌标识没有作为当前资质或现行授权发布。第 29 页为业务邮箱。 |
| 足球画册 1–2 页 | 第 1 页为封面。第 2 页核对 7 个印刷款号和对应前后视图，保留 `raw/page1.png` 作为取图位置对照。 |

`styles.psv` 每行以竖线分隔，依次为款号或系列标识、中文品名、英文品名、中英文外观说明、中英文细节问题及中英文答案。程序依据相邻或相关参考款建立成对比较，保留两份来源。款号、外观、图号及工厂人数不作尺寸、克重、成分等产品数值规格。询样和公开发布前需向企业核实规格、图款、品牌标识及图片使用授权。
