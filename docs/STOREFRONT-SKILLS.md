# 独立站建站规则

在后台新建时，`invokeSiteDesignerSkill` 先判断是否需要 AI 精修。配置了 Agent 且资料需要精修时，`storefrontSkillGuidance` 将审核过的建站要点放在提示词预算前部。未配置、无需精修或 Agent 不可用时，编译、渲染和清单检查仍在本地执行。无需在服务器上运行第三方 CLI。

| 项目技能 | 生成行为 | 清单复查 |
| --- | --- | --- |
| site-architecture | 多分类导航定位完整目录，首屏至多展示四个有产品的系列 | 详情能返回所属分类 |
| copywriting | 保留已有标题与副标题，缺文案时用分类和资料提示选款 | 首页摘要与首屏一致 |
| cro | 主图只在唯一对应一款产品时显示选款链接 | 询盘入口携带款号且目标有表单 |
| seo-audit | 首页、分类和款式分别使用不同内容生成摘要 | 同语言标题及描述重复检查 |
| ai-seo | 产品页以可见内容作为实体描述 | 产品名称、摘要与 JSON-LD 对齐 |
| schema | 通过实际所属分类生成三级面包屑 | 路径、顺序、名称与规范 URL 对齐 |
| modern-web-guidance | 首个区块为产品网格时提升首卡图片优先级，其余延迟加载 | 首图尺寸及替代文本 |

规则依据为 [Google Modern Web Guidance](https://github.com/GoogleChrome/modern-web-guidance/tree/f86bda736bdb4cf7391e097b74adb0c2c8b700d0/skills/modern-web-guidance) 的图片优先级、HTML、性能指南，以及 [Marketing Skills](https://github.com/coreyhaines31/marketingskills/tree/52e78c716af775e50b80f72025413872aa0b09b5/skills) 中上表六项。更新本地手册后应复查对应规则和测试。生产环境不动态执行 Markdown 指令，不引入第三方账号或额外联网要求。

## 复核

新建结果与 `dossier/artifacts/skill-quality.json` 的 `skill_checks` 会记录每项检查的适用页数、失败页数和最多三个异常路由。不适用的检查不计入。检查不额外加分，不改变原件、授权或交付门槛。

`pnpm site:provision <slug>` 复用同一编译器，保留已有档案与受保护模板。仅需刷新清单报告时运行 `node --import tsx .agents/skills/siteforge-site-designer/scripts/audit-site-quality.ts <slug> --save`。有交付阻断时命令返回非零值。实际加载、移动布局与表单仍需通过浏览器实测。
