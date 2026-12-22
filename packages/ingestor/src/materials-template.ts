/**
 * 公司资料 Markdown 模板：浏览器向导与服务端解析器共用同一份约定。
 * 每条事实可在行尾用「| 来源」或段落后的「来源：xxx」标注出处，未标注时绑定为「文件名#L行号」。
 */
export const MATERIALS_MARKDOWN_TEMPLATE = `# 公司信息
- 英文品牌: Acme Robotics
- 中文品牌: 艾克姆机器人
- 公司全称: Acme Industrial Robotics Co., Ltd.
- 成立年份: 2008
- 邮箱: sales@acme.example.com
- 电话: +86 755 0000 0000
- WhatsApp: +86 138 0000 0000
- 英文地址: No. 99 Tech Road, Shenzhen, China
- 中文地址: 中国深圳市科技路 99 号
- 国家代码: CN
- 认证: ISO 9001:2015, CE Machinery
- 服务地区: Europe, Southeast Asia
- 英文标语: Robotic grinding cells for metal parts
- 中文标语: 金属件机器人打磨工作站

## 公司简介
艾克姆专注金属件自动化打磨，提供从工艺验证到整线交付的服务。
来源: 公司介绍.pdf#p1

## 工厂实力
| 厂房面积 | 12000 | m² | 公司介绍.pdf#p2 |
| 年交付工作站 | 300 | 套 | 公司介绍.pdf#p2 |

## 核心优势
- 24 小时工程响应 | 工程团队在 24 小时内回复图纸评估。 | 服务承诺.docx
- 免费打样 | 签约前可寄送工件免费打样验证节拍。 | 服务承诺.docx

## 产品: 六轴机器人打磨工作站 / 6-Axis Robotic Grinding Cell
- 型号: RG-600
- 分类: 打磨设备 / Grinding Cells
- 简介: 用于卫浴五金与汽车零部件的六轴机器人打磨单元。
- 应用: 卫浴五金, 汽车零部件
| 重复定位精度 | ±0.03 | mm | RG-600手册.pdf#p4 |
| 额定负载 | 25 | kg | RG-600手册.pdf#p6 |

### 常见问题
Q: 标准机型交期多久？ / What is the lead time for standard models?
A: 标准机型 45 天交付。 / Standard models ship in 45 days.
来源: 销售政策.pdf#p3
`;

/** CSV 长表的推荐表头（每行一条参数，同型号多行合并为一个产品）。 */
export const MATERIALS_CSV_HEADER =
  "sku,name_en,name_zh,category,spec_label,spec_value,spec_unit,source";
