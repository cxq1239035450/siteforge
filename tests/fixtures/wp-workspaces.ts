/**
 * @file WP-01 ~ WP-11 自包含标准工作区测试夹具工厂
 * @description 在临时目录中确定性生成 6 套跨行业、跨语种、含真实位图与缺图边界的完整标准工作区，
 * 彻底消除测试对 `.gitignore` 忽略目录 `workspaces/*` 的耦合，保证任意干净检出环境均可复现全部验收断言。
 */
import { deflateSync } from "node:zlib";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  CompiledTenantSiteSchema,
  EnterpriseDossierSchema,
  TemplateBlueprintSchema,
  type CompiledTenantSite,
  type EnterpriseDossier,
  type TemplateBlueprint,
} from "@siteforge/contracts";
import {
  SiteGeneratorEngine,
  resolveTenantWorkspacePaths,
  type TenantWorkspacePaths,
} from "@siteforge/generator";

export const WP_STANDARD_WORKSPACE_SLUGS = [
  "atlas-valve",
  "llm-live-robotics",
  "lumen-optics",
  "nordic-hvac",
  "terra-ceramics",
  "verve-knitwear",
] as const;

export type WpStandardWorkspaceSlug = (typeof WP_STANDARD_WORKSPACE_SLUGS)[number];

export interface WpLoadedWorkspace {
  slug: WpStandardWorkspaceSlug;
  root: string;
  paths: TenantWorkspacePaths;
  dossier: EnterpriseDossier;
  blueprint: TemplateBlueprint;
  site: CompiledTenantSite;
}

export interface WpWorkspaceFixtureSuite {
  root: string;
  slugs: readonly WpStandardWorkspaceSlug[];
  load: (slug: WpStandardWorkspaceSlug) => WpLoadedWorkspace;
  cleanup: () => void;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

/** 计算 PNG 分块所需的标准 IEEE CRC-32 校验值。 */
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

/** 封装标准 PNG 数据块（长度 + 4 字节类型 + 载荷 + CRC-32）。 */
function makePngChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type, "ascii");
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

const PNG_CACHE = new Map<string, Buffer>();

/**
 * 同步生成可被 sharp 与位图尺寸校验器正常解析的真实 RGB PNG 缓冲（大于 5 KiB 展示图阈值）。
 * 采用低重复斜向纹理确保压缩后体积稳定达标且每个 seed 拥有唯一 SHA-256。
 */
export function createValidTestPng(
  seed: number,
  width = 1200,
  height = 900
): Buffer {
  const key = `${seed}:${width}x${height}`;
  const cached = PNG_CACHE.get(key);
  if (cached) return cached;

  const stride = width * 3 + 1;
  const raw = Buffer.alloc(stride * height);
  const baseR = (seed * 53 + 29) & 0xff;
  const baseG = (seed * 97 + 61) & 0xff;
  const baseB = (seed * 131 + 89) & 0xff;

  let state = (seed * 2654435761 + 1013904223) >>> 0;
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * stride;
    raw[rowStart] = 0;
    const isBand = y >= Math.floor(height * 0.25) && y <= Math.floor(height * 0.75);
    for (let x = 0; x < width; x += 1) {
      const px = rowStart + 1 + x * 3;
      if (isBand && (x & 3) === 0) {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      }
      const jitter = isBand ? (state >>> 24) & 0x1f : 0;
      raw[px] = (baseR + ((x * 3 + y) & 0x3f) + jitter) & 0xff;
      raw[px + 1] = (baseG + ((x + y * 5) & 0x3f) + jitter) & 0xff;
      raw[px + 2] = (baseB + (((x ^ y) * 3) & 0x3f) + jitter) & 0xff;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = deflateSync(raw, { level: 1 });
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    makePngChunk("IHDR", ihdr),
    makePngChunk("IDAT", idat),
    makePngChunk("IEND", Buffer.alloc(0)),
  ]);
  PNG_CACHE.set(key, png);
  return png;
}

/** 构造通过对比度与多页面完整性校验的基础模板蓝图。 */
function makeStandardBlueprint(overrides?: {
  primaryColor?: string;
  accentColor?: string;
  surfaceColor?: string;
  headingFont?: string;
  bodyFont?: string;
  heroVariant?: "split" | "centered" | "editorial-fullbleed";
  homeSections?: TemplateBlueprint["pageLayouts"][number]["sections"];
}): TemplateBlueprint {
  return TemplateBlueprintSchema.parse({
    templateId: "b2b-industrial-payload-v2",
    stack: "nextjs-payload",
    designTokens: {
      primaryColor: overrides?.primaryColor ?? "#0F2940",
      accentColor: overrides?.accentColor ?? "#C13922",
      surfaceColor: overrides?.surfaceColor ?? "#F8FAFC",
      textColor: "#0F172A",
      neutralPalette: "slate",
      headingFont: overrides?.headingFont ?? "Plus Jakarta Sans",
      bodyFont: overrides?.bodyFont ?? "Inter",
      borderRadius: "6px",
      radius: "soft",
      headerStyle: "light",
      heroVariant: overrides?.heroVariant ?? "split",
      cardStyle: "bordered",
    },
    pageLayouts: [
      {
        pageType: "home",
        routePattern: "/[locale]",
        sections: overrides?.homeSections ?? [
          "HeroMetricsBlock",
          "FeatureHighlightsBlock",
          "CategoryMatrixBlock",
          "ProductSpecTableBlock",
          "FactoryProofGalleryBlock",
          "ComparisonMatrixBlock",
          "BuyerFaqAccordionBlock",
          "RfqInquiryFormBlock",
        ],
        requiredSchemas: ["Organization", "BreadcrumbList"],
      },
      {
        pageType: "category-index",
        routePattern: "/[locale]/categories/[category]",
        sections: [
          "ProductShowcaseGridBlock",
          "ComparisonMatrixBlock",
          "RfqInquiryFormBlock",
        ],
        requiredSchemas: ["CollectionPage", "BreadcrumbList"],
      },
      {
        pageType: "product-detail",
        routePattern: "/[locale]/products/[slug]",
        sections: [
          "HeroMetricsBlock",
          "ProductSpecTableBlock",
          "FactoryProofGalleryBlock",
          "BuyerFaqAccordionBlock",
          "RfqInquiryFormBlock",
        ],
        requiredSchemas: ["Product", "BreadcrumbList"],
      },
      {
        pageType: "about",
        routePattern: "/[locale]/about",
        sections: [
          "HeroMetricsBlock",
          "FactoryProofGalleryBlock",
          "RfqInquiryFormBlock",
        ],
        requiredSchemas: ["Organization", "BreadcrumbList"],
      },
      {
        pageType: "contact",
        routePattern: "/[locale]/contact",
        sections: ["RfqInquiryFormBlock", "FactoryProofGalleryBlock"],
        requiredSchemas: ["Organization", "BreadcrumbList"],
      },
    ],
  });
}

interface SyntheticWorkspaceSpec {
  slug: WpStandardWorkspaceSlug;
  dossier: EnterpriseDossier;
  blueprint: TemplateBlueprint;
  images: ReadonlyArray<{ filename: string; seed: number; width: number; height: number }>;
}

/** 构造 6 套覆盖全行业、多语种、实拍完备/缺图/存量迁移边界的合成工作区规格。 */
function buildSyntheticWorkspaceSpecs(): SyntheticWorkspaceSpec[] {
  const roboticsDossier = EnterpriseDossierSchema.parse({
    tenantId: "llm-live-robotics",
    industry: "industrial",
    brandName: { en: "Kova Robotics Systems", zh: "科瓦工业机器人系统" },
    legalName: "Kova Robotics Automation Co., Ltd.",
    foundedYear: 2015,
    locales: ["en", "zh"],
    defaultLocale: "en",
    domain: "https://llm-live-robotics.example.com",
    valueProposition: {
      headline: {
        en: "6-Axis Industrial Cobot Cells for Precision Welding & Assembly",
        zh: "六轴工业协作机器人焊接与装配工作站",
      },
      subheadline: {
        en: "Laser-calibrated robotic arms with verified payload, reach, and ISO 10218-1 compliance.",
        zh: "经激光标定的工业协作机械臂，提供可核验负载、臂展与 ISO 10218-1 安全认证规格。",
      },
    },
    contact: {
      email: "sales@llm-live-robotics.example.com",
      phone: "+86-512-6288-4100",
      addresses: [
        {
          label: "Suzhou Robotics Plant",
          countryCode: "CN",
          fullAddress: {
            en: "No. 88 Xinghu Street, Suzhou Industrial Park, Jiangsu, China",
            zh: "中国江苏省苏州工业园区星湖街88号",
          },
        },
      ],
    },
    trustSignals: {
      certifications: ["ISO 10218-1", "ISO 9001:2015", "CE"],
      factoryMetrics: [
        {
          key: "annual_output",
          label: { en: "Annual Arm Output", zh: "年产机械臂" },
          value: "2,400",
          unit: "units/yr",
          verifiedSource: "kova-profile-2026.pdf#p2",
        },
        {
          key: "calibration_accuracy",
          label: { en: "Laser Tracker Verification", zh: "激光跟踪仪标定" },
          value: "±0.02",
          unit: "mm",
          verifiedSource: "kova-profile-2026.pdf#p3",
        },
      ],
      clientRegions: ["Germany", "Japan", "North America"],
    },
    heroMedia: {
      id: "kr-hero",
      path: "/media/kr-hero.png",
      alt: {
        en: "Kova 6-axis industrial welding cobot cell on calibration bay",
        zh: "科瓦六轴工业焊接协作机器人标定工位实拍",
      },
      width: 1600,
      height: 900,
      isHero: true,
      provenance: "original",
      usage: "product-evidence",
      verifiedSource: "kova-catalog-2026.pdf#p1",
    },
    factoryMedia: [
      {
        id: "kr-factory-01",
        path: "/media/kr-factory.png",
        alt: {
          en: "Kova Suzhou robotics assembly and burn-in testing line",
          zh: "科瓦苏州工业机器人总装与老化测试产线",
        },
        width: 1200,
        height: 800,
        isHero: false,
        provenance: "original",
        usage: "company-evidence",
        verifiedSource: "kova-profile-2026.pdf#p4",
      },
    ],
    categories: [
      { slug: "welding-cobots", names: { en: "Welding Cobots", zh: "焊接协作机器人" } },
      { slug: "palletizing-arms", names: { en: "Palletizing Robotic Arms", zh: "码垛机械臂" } },
    ],
    products: [
      {
        slug: "kr-60-welding-cobot",
        sku: "KR-60W",
        categorySlug: "welding-cobots",
        names: { en: "KR-60W Arc Welding Cobot", zh: "KR-60W 弧焊协作机器人" },
        summaries: {
          en: "6-axis hollow-wrist arc welding arm rated for 12 kg payload with 1,450 mm reach and IP65 wrist sealing.",
          zh: "中空腕部六轴弧焊协作机械臂，额定负载 12 kg，工作半径 1,450 mm，腕部防护等级 IP65。",
        },
        specs: [
          {
            key: "payload",
            label: { en: "Rated Payload", zh: "额定负载" },
            value: "12",
            unit: "kg",
            verifiedSource: "kova-catalog-2026.pdf#p4",
          },
          {
            key: "reach",
            label: { en: "Maximum Reach", zh: "最大臂展" },
            value: "1,450",
            unit: "mm",
            verifiedSource: "kova-catalog-2026.pdf#p4",
          },
          {
            key: "repeatability",
            label: { en: "Pose Repeatability", zh: "重复定位精度" },
            value: "±0.02",
            unit: "mm",
            verifiedSource: "kova-catalog-2026.pdf#p4",
          },
          {
            key: "protection_rating",
            label: { en: "Wrist Protection", zh: "腕部防护等级" },
            value: "IP65",
            verifiedSource: "kova-catalog-2026.pdf#p4",
          },
        ],
        applications: ["MIG/TIG welding", "Automotive sub-frames"],
        mediaAssets: [
          {
            id: "kr-60-main",
            path: "/media/kr-60.png",
            alt: { en: "KR-60W arc welding cobot arm", zh: "KR-60W 弧焊协作机械臂实拍" },
            width: 1200,
            height: 900,
            isHero: true,
            provenance: "original",
            usage: "product-evidence",
            verifiedSource: "kova-catalog-2026.pdf#p4@KR-60W",
          },
        ],
        faqs: [
          {
            question: {
              en: "Which welding power sources integrate with KR-60W?",
              zh: "KR-60W 支持对接哪些焊接电源？",
            },
            answer: {
              en: "KR-60W provides EtherCAT and Modbus TCP I/O interfaces tested with Fronius, Panasonic, and Megmeet MIG/TIG power sources.",
              zh: "KR-60W 标配 EtherCAT 与 Modbus TCP 通讯接口，已实测兼容福尼斯、松下与麦格米特弧焊电源。",
            },
            verifiedSource: "kova-catalog-2026.pdf#p5",
          },
        ],
      },
      {
        slug: "kr-120-heavy-weld",
        sku: "KR-120W",
        categorySlug: "welding-cobots",
        names: { en: "KR-120W Long-Reach Welding Arm", zh: "KR-120W 长臂展焊接机械臂" },
        summaries: {
          en: "Extended 1,850 mm reach welding manipulator engineered for structural steel frames and multi-pass seam tracking.",
          zh: "1,850 mm 长臂展重型焊接机械臂，适用于钢结构框架与多层多道焊缝跟踪作业。",
        },
        specs: [
          {
            key: "payload",
            label: { en: "Rated Payload", zh: "额定负载" },
            value: "20",
            unit: "kg",
            verifiedSource: "kova-catalog-2026.pdf#p6",
          },
          {
            key: "reach",
            label: { en: "Maximum Reach", zh: "最大臂展" },
            value: "1,850",
            unit: "mm",
            verifiedSource: "kova-catalog-2026.pdf#p6",
          },
          {
            key: "repeatability",
            label: { en: "Pose Repeatability", zh: "重复定位精度" },
            value: "±0.03",
            unit: "mm",
            verifiedSource: "kova-catalog-2026.pdf#p6",
          },
        ],
        applications: ["Structural steel fabrication", "Heavy equipment frames"],
        mediaAssets: [
          {
            id: "kr-120-main",
            path: "/media/kr-120.png",
            alt: { en: "KR-120W long-reach welding arm", zh: "KR-120W 长臂展焊接机械臂实拍" },
            width: 1200,
            height: 900,
            isHero: true,
            provenance: "original",
            usage: "product-evidence",
            verifiedSource: "kova-catalog-2026.pdf#p6@KR-120W",
          },
        ],
        faqs: [],
      },
      {
        slug: "kr-20p-palletizer",
        sku: "KR-20P",
        categorySlug: "palletizing-arms",
        names: { en: "KR-20P End-of-Line Palletizing Arm", zh: "KR-20P 产线末端码垛机械臂" },
        summaries: {
          en: "Compact 25 kg payload palletizing arm handling up to 11 cartons per minute on dual-pallet footprints.",
          zh: "紧凑型 25 kg 负载码垛机械臂，支持双托盘交替作业，标准节拍可达 11 箱/分钟。",
        },
        specs: [
          {
            key: "payload",
            label: { en: "Rated Payload", zh: "额定负载" },
            value: "25",
            unit: "kg",
            verifiedSource: "kova-catalog-2026.pdf#p8",
          },
          {
            key: "reach",
            label: { en: "Maximum Reach", zh: "最大臂展" },
            value: "1,700",
            unit: "mm",
            verifiedSource: "kova-catalog-2026.pdf#p8",
          },
          {
            key: "cycle_rate",
            label: { en: "Cycle Rate", zh: "码垛节拍" },
            value: "11",
            unit: "picks/min",
            verifiedSource: "kova-catalog-2026.pdf#p8",
          },
        ],
        applications: ["Carton palletizing", "Battery pack assembly"],
        mediaAssets: [
          {
            id: "kr-20p-main",
            path: "/media/kr-20p.png",
            alt: { en: "KR-20P palletizing robotic arm", zh: "KR-20P 码垛机械臂实拍" },
            width: 1200,
            height: 900,
            isHero: true,
            provenance: "original",
            usage: "product-evidence",
            verifiedSource: "kova-catalog-2026.pdf#p8@KR-20P",
          },
        ],
        faqs: [],
      },
    ],
    caseStudies: [
      {
        id: "kr-case-1",
        title: {
          en: "Dual-Arm Battery Tray Welding Line",
          zh: "双机协同电池托盘焊接产线",
        },
        industry: { en: "EV Battery Enclosures", zh: "新能源电池托盘" },
        summary: {
          en: "Two KR-60W cells paired with laser seam tracking standardized weld penetration across aluminum tray frames.",
          zh: "两套 KR-60W 焊接单元配合激光焊缝跟踪，实现铝合金电池托盘焊缝熔深稳定控制。",
        },
        outcome: {
          en: "Documented ±0.02 mm path repeatability in factory acceptance tests.",
          zh: "出厂验收实测轨迹重复精度达 ±0.02 mm。",
        },
        verifiedSource: "kova-cases-2026.pdf#p1",
        image: {
          id: "kr-case-1-img",
          path: "/media/kr-case-1.png",
          alt: { en: "Battery tray welding robot cell", zh: "电池托盘焊接工作站实拍" },
          width: 1200,
          height: 800,
          isHero: false,
          provenance: "original",
          usage: "case-evidence",
          verifiedSource: "kova-cases-2026.pdf#p1",
        },
      },
    ],
  });

  const verveDossier = EnterpriseDossierSchema.parse({
    tenantId: "verve-knitwear",
    industry: "apparel",
    subVertical: "knitwear-atelier",
    brandName: { en: "Verve Knitwear Studio", zh: "维孚针织制衣工坊" },
    legalName: "Verve Knitwear Manufacturing Co., Ltd.",
    foundedYear: 2014,
    locales: ["en", "zh"],
    defaultLocale: "en",
    domain: "https://verve-knitwear.example.com",
    valueProposition: {
      headline: {
        en: "Fine-Gauge Merino & Cashmere Knitwear OEM Production",
        zh: "细针美丽奴与羊绒针织成衣代工制造",
      },
      subheadline: {
        en: "Fully-fashioned flat-knit sweaters and cardigans crafted with traceable yarn lots and OEKO-TEX certified dyeing.",
        zh: "全成型电脑横机毛衣与开衫定制，提供可溯源纱线批次与 OEKO-TEX 环保染整。",
      },
    },
    contact: {
      email: "atelier@verve-knitwear.example.com",
      phone: "+86-573-8821-3300",
      addresses: [
        {
          label: "Tongxiang Knitwear Mill",
          countryCode: "CN",
          fullAddress: {
            en: "No. 42 Puyuan Textile Park, Tongxiang, Zhejiang, China",
            zh: "中国浙江省桐乡市濮院针织园区42号",
          },
        },
      ],
    },
    trustSignals: {
      certifications: ["OEKO-TEX Standard 100", "BSCI"],
      factoryMetrics: [
        {
          key: "flat_knit_machines",
          label: { en: "Stoll & Shima Machines", zh: "电脑横机台数" },
          value: "68",
          unit: "sets",
          verifiedSource: "verve-profile-2026.pdf#p2",
        },
      ],
      clientRegions: ["United Kingdom", "France", "United States"],
    },
    heroMedia: {
      id: "vk-hero",
      path: "/media/vk-hero.png",
      alt: {
        en: "Verve autumn-winter merino knitwear collection editorial lookbook",
        zh: "维孚秋冬美丽奴针织系列画册实拍",
      },
      width: 1600,
      height: 900,
      isHero: true,
      provenance: "original",
      usage: "product-evidence",
      verifiedSource: "verve-lookbook-2026.pdf#p1",
    },
    factoryMedia: [
      {
        id: "vk-atelier",
        path: "/media/vk-atelier.png",
        alt: {
          en: "Verve computerized flat-knitting floor and linking inspection bench",
          zh: "维孚电脑横机织造车间与缝盘质检工位",
        },
        width: 1200,
        height: 800,
        isHero: false,
        provenance: "original",
        usage: "company-evidence",
        verifiedSource: "verve-profile-2026.pdf#p3",
      },
    ],
    categories: [
      { slug: "merino-sweaters", names: { en: "Merino Wool Sweaters", zh: "美丽奴羊毛毛衣" } },
      { slug: "cashmere-cardigans", names: { en: "Cashmere Cardigans", zh: "山羊绒开衫" } },
    ],
    products: [
      {
        slug: "vk-merino-crewneck",
        sku: "VK-M1201",
        categorySlug: "merino-sweaters",
        names: { en: "12GG Extra-Fine Merino Crewneck", zh: "12 针超细美丽奴圆领毛衣" },
        summaries: {
          en: "12-gauge fully-fashioned crewneck knit from 19.5-micron Australian merino with tubular rib cuffs.",
          zh: "采用 19.5 微米澳洲美丽奴纱线 12 针全成型织造，配双层罗纹袖口与加固领口。",
        },
        specs: [
          {
            key: "gauge",
            label: { en: "Knit Gauge", zh: "针型" },
            value: "12GG",
            verifiedSource: "verve-lookbook-2026.pdf#p4",
          },
          {
            key: "garment_weight",
            label: { en: "Garment Weight", zh: "成衣克重" },
            value: "285",
            unit: "g",
            verifiedSource: "verve-lookbook-2026.pdf#p4",
          },
          {
            key: "moq",
            label: { en: "MOQ per Color", zh: "单色起订量" },
            value: "150",
            unit: "pcs",
            verifiedSource: "verve-lookbook-2026.pdf#p4",
          },
        ],
        attributes: [
          {
            key: "composition",
            label: { en: "Yarn Composition", zh: "纱线成分" },
            value: { en: "100% Extra-Fine Merino Wool", zh: "100% 超细美丽奴羊毛" },
            verifiedSource: "verve-lookbook-2026.pdf#p4",
          },
        ],
        applications: ["Private label knitwear", "Boutique collections"],
        mediaAssets: [
          {
            id: "vk-01",
            path: "/media/vk-01.png",
            alt: { en: "12GG merino crewneck flat-lay sample", zh: "12 针美丽奴圆领毛衣实拍" },
            width: 1200,
            height: 1500,
            isHero: true,
            provenance: "original",
            usage: "product-evidence",
            verifiedSource: "verve-lookbook-2026.pdf#p4@VK-M1201",
          },
        ],
        faqs: [
          {
            question: { en: "What is the sample lead time for custom yarn colors?", zh: "定制纱线色号的打样周期是多久？" },
            answer: {
              en: "Stock-service merino shades sample in 7 working days; custom lab-dip dyeing requires 14 working days.",
              zh: "现货色纱打样 7 个工作日完成，定制色卡染纱周期为 14 个工作日。",
            },
            verifiedSource: "verve-lookbook-2026.pdf#p5",
          },
        ],
      },
      {
        slug: "vk-merino-turtleneck",
        sku: "VK-M1402",
        categorySlug: "merino-sweaters",
        names: { en: "14GG Fine-Rib Merino Turtleneck", zh: "14 针细罗纹美丽奴高领衫" },
        summaries: {
          en: "Lightweight 14-gauge 2x2 rib turtleneck constructed for layered womenswear capsules with anti-pilling wash.",
          zh: "轻薄 14 针 2x2 罗纹高领打底衫，经抗起球缩绒洗水处理，适合女装叠穿系列。",
        },
        specs: [
          {
            key: "gauge",
            label: { en: "Knit Gauge", zh: "针型" },
            value: "14GG",
            verifiedSource: "verve-lookbook-2026.pdf#p6",
          },
          {
            key: "garment_weight",
            label: { en: "Garment Weight", zh: "成衣克重" },
            value: "240",
            unit: "g",
            verifiedSource: "verve-lookbook-2026.pdf#p6",
          },
          {
            key: "moq",
            label: { en: "MOQ per Color", zh: "单色起订量" },
            value: "200",
            unit: "pcs",
            verifiedSource: "verve-lookbook-2026.pdf#p6",
          },
        ],
        attributes: [
          {
            key: "composition",
            label: { en: "Yarn Composition", zh: "纱线成分" },
            value: { en: "100% Australian Merino", zh: "100% 澳洲美丽奴羊毛" },
            verifiedSource: "verve-lookbook-2026.pdf#p6",
          },
        ],
        applications: ["Womenswear capsules", "Department store OEM"],
        mediaAssets: [
          {
            id: "vk-02",
            path: "/media/vk-02.png",
            alt: { en: "14GG fine-rib merino turtleneck", zh: "14 针美丽奴高领衫实拍" },
            width: 1200,
            height: 1500,
            isHero: true,
            provenance: "original",
            usage: "product-evidence",
            verifiedSource: "verve-lookbook-2026.pdf#p6@VK-M1402",
          },
        ],
        faqs: [],
      },
      {
        slug: "vk-cashmere-cardigan",
        sku: "VK-C0701",
        categorySlug: "cashmere-cardigans",
        names: { en: "7GG 4-Ply Cashmere Relaxed Cardigan", zh: "7 针四股羊绒宽松开衫" },
        summaries: {
          en: "Mid-weight 7-gauge Inner Mongolian Grade-A cashmere cardigan finished with natural horn buttons and patch pockets.",
          zh: "7 针四股内蒙古 A 级山羊绒中厚开衫，配天然牛角扣与手工贴袋工艺。",
        },
        specs: [
          {
            key: "gauge",
            label: { en: "Knit Gauge", zh: "针型" },
            value: "7GG",
            verifiedSource: "verve-lookbook-2026.pdf#p8",
          },
          {
            key: "garment_weight",
            label: { en: "Garment Weight", zh: "成衣克重" },
            value: "410",
            unit: "g",
            verifiedSource: "verve-lookbook-2026.pdf#p8",
          },
          {
            key: "moq",
            label: { en: "MOQ per Color", zh: "单色起订量" },
            value: "100",
            unit: "pcs",
            verifiedSource: "verve-lookbook-2026.pdf#p8",
          },
        ],
        attributes: [
          {
            key: "composition",
            label: { en: "Yarn Composition", zh: "纱线成分" },
            value: { en: "100% Grade-A Cashmere", zh: "100% A 级山羊绒" },
            verifiedSource: "verve-lookbook-2026.pdf#p8",
          },
        ],
        applications: ["Luxury knitwear brands", "Seasonal outerwear"],
        mediaAssets: [
          {
            id: "vk-03",
            path: "/media/vk-03.png",
            alt: { en: "7GG 4-ply cashmere cardigan", zh: "7 针四股羊绒开衫实拍" },
            width: 1200,
            height: 1500,
            isHero: true,
            provenance: "original",
            usage: "product-evidence",
            verifiedSource: "verve-lookbook-2026.pdf#p8@VK-C0701",
          },
        ],
        faqs: [],
      },
      {
        slug: "vk-cashmere-polo",
        sku: "VK-C1204",
        categorySlug: "cashmere-cardigans",
        names: { en: "12GG Milano-Stitch Cashmere Knit Polo", zh: "12 针米兰织法羊绒针织 Polo" },
        summaries: {
          en: "Structured Milano-stitch cashmere polo collar knit maintaining clean lapel drape after repeated steam pressing.",
          zh: "采用紧致米兰组织织造的 12 针羊绒翻领针织衫，经蒸汽整烫后领型依然挺括。",
        },
        specs: [
          {
            key: "gauge",
            label: { en: "Knit Gauge", zh: "针型" },
            value: "12GG",
            verifiedSource: "verve-lookbook-2026.pdf#p10",
          },
          {
            key: "garment_weight",
            label: { en: "Garment Weight", zh: "成衣克重" },
            value: "315",
            unit: "g",
            verifiedSource: "verve-lookbook-2026.pdf#p10",
          },
          {
            key: "moq",
            label: { en: "MOQ per Color", zh: "单色起订量" },
            value: "120",
            unit: "pcs",
            verifiedSource: "verve-lookbook-2026.pdf#p10",
          },
        ],
        attributes: [
          {
            key: "composition",
            label: { en: "Yarn Composition", zh: "纱线成分" },
            value: { en: "70% Cashmere / 30% Silk", zh: "70% 山羊绒 / 30% 真丝" },
            verifiedSource: "verve-lookbook-2026.pdf#p10",
          },
        ],
        applications: ["Resort knitwear", "Boutique tailoring"],
        mediaAssets: [
          {
            id: "vk-04",
            path: "/media/vk-04.png",
            alt: { en: "12GG Milano-stitch cashmere knit polo", zh: "12 针米兰织法羊绒 Polo 实拍" },
            width: 1200,
            height: 1500,
            isHero: true,
            provenance: "original",
            usage: "product-evidence",
            verifiedSource: "verve-lookbook-2026.pdf#p10@VK-C1204",
          },
        ],
        faqs: [],
      },
    ],
  });

  const lumenDossier = EnterpriseDossierSchema.parse({
    tenantId: "lumen-optics",
    industry: "components",
    subVertical: "optics-vision",
    brandName: { en: "Lumen Machine Vision Optics", zh: "流明机器视觉光学" },
    legalName: "Lumen Precision Optics Co., Ltd.",
    foundedYear: 2017,
    locales: ["en", "zh"],
    defaultLocale: "en",
    domain: "https://lumen-optics.example.com",
    valueProposition: {
      headline: {
        en: "Bi-Telecentric Machine Vision Lenses & Coaxial Illuminators",
        zh: "双远心机器视觉镜头与同轴照明光源",
      },
      subheadline: {
        en: "Low-distortion optical assemblies with verified MTF, working distance, and telecentricity specifications.",
        zh: "低畸变工业视觉光学组件，提供可溯源 MTF、工作距离与远心度实测规格。",
      },
    },
    contact: {
      email: "optics@lumen-optics.example.com",
      phone: "+86-27-8765-2210",
      addresses: [
        {
          label: "Wuhan Optics Valley Lab",
          countryCode: "CN",
          fullAddress: {
            en: "No. 19 Gaoxin 2nd Road, Optics Valley, Wuhan, Hubei, China",
            zh: "中国湖北省武汉市光谷高新二路19号",
          },
        },
      ],
    },
    trustSignals: {
      certifications: ["ISO 9001:2015", "RoHS"],
      factoryMetrics: [
        {
          key: "cleanroom_class",
          label: { en: "Optical Assembly Cleanroom", zh: "光学装配洁净室" },
          value: "ISO Class 6",
          verifiedSource: "lumen-datasheet-2026.pdf#p2",
        },
      ],
      clientRegions: ["China", "South Korea", "Germany"],
    },
    factoryMedia: [],
    caseStudies: [],
    categories: [
      { slug: "telecentric-lenses", names: { en: "Bi-Telecentric Lenses", zh: "双远心镜头" } },
      { slug: "coaxial-illuminators", names: { en: "Coaxial Illuminators", zh: "同轴光源" } },
    ],
    products: [
      {
        slug: "lo-tl05-telecentric",
        sku: "LO-TL05",
        categorySlug: "telecentric-lenses",
        names: { en: "LO-TL05 0.5x Bi-Telecentric Lens", zh: "LO-TL05 0.5x 双远心镜头" },
        summaries: {
          en: "C-mount 0.5x bi-telecentric lens for 2/3-inch sensors with distortion under 0.05% at 110 mm working distance.",
          zh: "适配 2/3 英寸传感器的 C 口 0.5 倍双远心镜头，110 mm 工作距离下畸变低于 0.05%。",
        },
        specs: [
          {
            key: "magnification",
            label: { en: "Magnification", zh: "倍率" },
            value: "0.5x",
            verifiedSource: "lumen-datasheet-2026.pdf#p3",
          },
          {
            key: "working_distance",
            label: { en: "Working Distance", zh: "工作距离" },
            value: "110",
            unit: "mm",
            verifiedSource: "lumen-datasheet-2026.pdf#p3",
          },
          {
            key: "telecentricity",
            label: { en: "Telecentricity", zh: "远心度" },
            value: "< 0.08",
            unit: "deg",
            verifiedSource: "lumen-datasheet-2026.pdf#p3",
          },
        ],
        applications: ["Semiconductor wafer gauging", "Connector pin inspection"],
        mediaAssets: [],
        faqs: [],
      },
      {
        slug: "lo-tl10-telecentric",
        sku: "LO-TL10",
        categorySlug: "telecentric-lenses",
        names: { en: "LO-TL10 1.0x Coaxial Telecentric Lens", zh: "LO-TL10 1.0x 同轴双远心镜头" },
        summaries: {
          en: "1.0x coaxial port telecentric objective tailored for specular glass and silicon die metrology.",
          zh: "带同轴光口的 1.0 倍双远心物镜，专为高反光玻璃与芯片晶圆精密量测设计。",
        },
        specs: [
          {
            key: "magnification",
            label: { en: "Magnification", zh: "倍率" },
            value: "1.0x",
            verifiedSource: "lumen-datasheet-2026.pdf#p4",
          },
          {
            key: "working_distance",
            label: { en: "Working Distance", zh: "工作距离" },
            value: "65",
            unit: "mm",
            verifiedSource: "lumen-datasheet-2026.pdf#p4",
          },
          {
            key: "telecentricity",
            label: { en: "Telecentricity", zh: "远心度" },
            value: "< 0.05",
            unit: "deg",
            verifiedSource: "lumen-datasheet-2026.pdf#p4",
          },
        ],
        applications: ["Silicon die inspection", "Glass edge metrology"],
        mediaAssets: [],
        faqs: [],
      },
      {
        slug: "lo-cx100-illuminator",
        sku: "LO-CX100",
        categorySlug: "coaxial-illuminators",
        names: { en: "LO-CX100 Collimated Coaxial LED Source", zh: "LO-CX100 准直同轴 LED 光源" },
        summaries: {
          en: "525 nm collimated telecentric illuminator with half-angle divergence below 2 degrees for shadow-free surface contrast.",
          zh: "525 nm 波长准直远心照明光源，发散半角小于 2 度，用于高对比度无影表面检测。",
        },
        specs: [
          {
            key: "wavelength",
            label: { en: "Peak Wavelength", zh: "峰值波长" },
            value: "525",
            unit: "nm",
            verifiedSource: "lumen-datasheet-2026.pdf#p6",
          },
          {
            key: "emitting_diameter",
            label: { en: "Emitting Aperture", zh: "发光口径" },
            value: "48",
            unit: "mm",
            verifiedSource: "lumen-datasheet-2026.pdf#p6",
          },
          {
            key: "voltage",
            label: { en: "Input Voltage", zh: "供电电压" },
            value: "24",
            unit: "VDC",
            verifiedSource: "lumen-datasheet-2026.pdf#p6",
          },
        ],
        applications: ["AOI surface inspection", "Wafer alignment"],
        mediaAssets: [],
        faqs: [],
      },
    ],
  });

  const atlasDossier = EnterpriseDossierSchema.parse({
    tenantId: "atlas-valve",
    industry: "industrial",
    subVertical: "valve-fluid",
    brandName: { en: "Atlas Industrial Valves", zh: "阿特拉斯工业阀门" },
    legalName: "Atlas Flow Control Valve Co., Ltd.",
    foundedYear: 2008,
    locales: ["en", "zh"],
    defaultLocale: "en",
    domain: "https://atlas-valve.example.com",
    valueProposition: {
      headline: {
        en: "API 6D Forged & Cast Industrial Ball and Gate Valves",
        zh: "API 6D 锻钢与铸钢工业球阀及闸阀",
      },
      subheadline: {
        en: "Hydrostatic-tested pipeline isolation valves from DN50 to DN600 rated up to Class 900.",
        zh: "全量水压试验管线截断阀门，通径覆盖 DN50 至 DN600，压力等级最高可达 Class 900。",
      },
    },
    contact: {
      email: "sales@atlas-valve.example.com",
      phone: "+86-577-6731-8800",
      addresses: [
        {
          label: "Wenzhou Valve Works",
          countryCode: "CN",
          fullAddress: {
            en: "No. 106 Oubei Industrial Zone, Yongjia, Wenzhou, Zhejiang, China",
            zh: "中国浙江省温州市永嘉县瓯北工业区106号",
          },
        },
      ],
    },
    trustSignals: {
      certifications: ["API 6D", "ISO 9001:2015", "CE PED 2014/68/EU"],
      factoryMetrics: [
        {
          key: "test_bays",
          label: { en: "Hydrostatic Test Bays", zh: "水压试压台" },
          value: "14",
          unit: "bays",
          verifiedSource: "atlas-profile-2026.pdf#p2",
        },
      ],
      clientRegions: ["Middle East", "Europe", "Southeast Asia"],
    },
    heroMedia: {
      id: "av-hero",
      path: "/media/av-hero.png",
      alt: {
        en: "Atlas Class 600 trunnion mounted ball valve assembly",
        zh: "阿特拉斯 Class 600 固定轴球阀整机实拍",
      },
      width: 1600,
      height: 900,
      isHero: true,
      provenance: "original",
      usage: "product-evidence",
      verifiedSource: "atlas-catalog-2026.pdf#p1",
    },
    factoryMedia: [
      {
        id: "av-factory",
        path: "/media/av-factory.png",
        alt: {
          en: "Atlas valve pressure testing and assembly bay",
          zh: "阿特拉斯阀门试压与总装车间实拍",
        },
        width: 1200,
        height: 800,
        isHero: false,
        provenance: "original",
        usage: "company-evidence",
        verifiedSource: "atlas-profile-2026.pdf#p2",
      },
    ],
    categories: [
      { slug: "ball-valves", names: { en: "Trunnion & Floating Ball Valves", zh: "固定式与浮动球阀" } },
      { slug: "gate-valves", names: { en: "Wedge Gate Valves", zh: "楔式闸阀" } },
    ],
    products: [
      {
        slug: "av-trunnion-ball-dn150",
        sku: "AV-TB150-600",
        categorySlug: "ball-valves",
        names: { en: "AV-TB150 Class 600 Trunnion Ball Valve", zh: "AV-TB150 Class 600 固定球阀" },
        summaries: {
          en: "API 6D bolted-bonnet trunnion ball valve in ASTM A216 WCB with double block and bleed seats.",
          zh: "符合 API 6D 标准的 ASTM A216 WCB 螺栓阀盖固定球阀，具备双截断与泄放（DBB）阀座。",
        },
        specs: [
          {
            key: "nominal_diameter",
            label: { en: "Nominal Diameter", zh: "公称通径" },
            value: "DN150",
            verifiedSource: "atlas-catalog-2026.pdf#p3",
          },
          {
            key: "pressure_rating",
            label: { en: "Pressure Rating", zh: "压力等级" },
            value: "Class 600",
            verifiedSource: "atlas-catalog-2026.pdf#p3",
          },
          {
            key: "body_material",
            label: { en: "Body Material", zh: "阀体材质" },
            value: "ASTM A216 WCB",
            verifiedSource: "atlas-catalog-2026.pdf#p3",
          },
          {
            key: "design_standard",
            label: { en: "Design Standard", zh: "设计标准" },
            value: "API 6D / ISO 17292",
            verifiedSource: "atlas-catalog-2026.pdf#p3",
          },
        ],
        applications: ["Oil and gas transmission", "Refinery isolation"],
        mediaAssets: [
          {
            id: "av-01",
            path: "/media/av-01.png",
            alt: { en: "AV-TB150 trunnion ball valve", zh: "AV-TB150 固定球阀实拍" },
            width: 1200,
            height: 900,
            isHero: true,
            provenance: "original",
            usage: "product-evidence",
            verifiedSource: "atlas-catalog-2026.pdf#p3@AV-TB150-600",
          },
        ],
        faqs: [
          {
            question: { en: "Are EN 10204 3.1 material certificates supplied?", zh: "是否随货提供 EN 10204 3.1 材质报告？" },
            answer: {
              en: "Every valve body and trim heat number ships with an EN 10204 3.1 mill test certificate and API 598 test sheet.",
              zh: "每台阀门的阀体与内件炉号均随货提供 EN 10204 3.1 材质证明与 API 598 试压报告。",
            },
            verifiedSource: "atlas-catalog-2026.pdf#p4",
          },
        ],
      },
      {
        slug: "av-floating-ball-dn80",
        sku: "AV-FB80-300",
        categorySlug: "ball-valves",
        names: { en: "AV-FB80 Stainless Floating Ball Valve", zh: "AV-FB80 不锈钢浮动球阀" },
        summaries: {
          en: "Two-piece CF8M stainless floating ball valve with fire-safe graphite packing and ISO 5211 actuator pad.",
          zh: "两片式 CF8M 不锈钢浮动球阀，配防火石墨填料与 ISO 5211 执行器安装平台。",
        },
        specs: [
          {
            key: "nominal_diameter",
            label: { en: "Nominal Diameter", zh: "公称通径" },
            value: "DN80",
            verifiedSource: "atlas-catalog-2026.pdf#p5",
          },
          {
            key: "pressure_rating",
            label: { en: "Pressure Rating", zh: "压力等级" },
            value: "Class 300",
            verifiedSource: "atlas-catalog-2026.pdf#p5",
          },
          {
            key: "body_material",
            label: { en: "Body Material", zh: "阀体材质" },
            value: "ASTM A351 CF8M",
            verifiedSource: "atlas-catalog-2026.pdf#p5",
          },
        ],
        applications: ["Chemical process lines", "Corrosive utility service"],
        mediaAssets: [
          {
            id: "av-02",
            path: "/media/av-02.png",
            alt: { en: "AV-FB80 stainless floating ball valve", zh: "AV-FB80 不锈钢浮动球阀实拍" },
            width: 1200,
            height: 900,
            isHero: true,
            provenance: "original",
            usage: "product-evidence",
            verifiedSource: "atlas-catalog-2026.pdf#p5@AV-FB80-300",
          },
        ],
        faqs: [],
      },
      {
        slug: "av-wedge-gate-dn200",
        sku: "AV-WG200-300",
        categorySlug: "gate-valves",
        names: { en: "AV-WG200 OS&Y Flexible Wedge Gate Valve", zh: "AV-WG200 明杆弹性楔式闸阀" },
        summaries: {
          en: "API 600 flanged rising-stem gate valve featuring Stellite 6 hardfaced seat rings for high-temperature steam.",
          zh: "API 600 法兰明杆闸阀，阀座堆焊司太立 6 号硬质合金，适用于高温蒸汽管线。",
        },
        specs: [
          {
            key: "nominal_diameter",
            label: { en: "Nominal Diameter", zh: "公称通径" },
            value: "DN200",
            verifiedSource: "atlas-catalog-2026.pdf#p7",
          },
          {
            key: "pressure_rating",
            label: { en: "Pressure Rating", zh: "压力等级" },
            value: "Class 300",
            verifiedSource: "atlas-catalog-2026.pdf#p7",
          },
          {
            key: "body_material",
            label: { en: "Body Material", zh: "阀体材质" },
            value: "ASTM A216 WCB",
            verifiedSource: "atlas-catalog-2026.pdf#p7",
          },
        ],
        applications: ["Power plant steam", "Tank farm isolation"],
        mediaAssets: [
          {
            id: "av-03",
            path: "/media/av-03.png",
            alt: { en: "AV-WG200 flexible wedge gate valve", zh: "AV-WG200 弹性楔式闸阀实拍" },
            width: 1200,
            height: 900,
            isHero: true,
            provenance: "original",
            usage: "product-evidence",
            verifiedSource: "atlas-catalog-2026.pdf#p7@AV-WG200-300",
          },
        ],
        faqs: [],
      },
    ],
    caseStudies: [
      {
        id: "av-case-1",
        title: { en: "Coastal Terminal Pipeline Isolation Package", zh: "沿海储运码头管线截断阀门包" },
        industry: { en: "Oil & Gas Storage", zh: "油气储运" },
        summary: {
          en: "Supplied 48 DN150–DN300 Class 600 trunnion ball valves with API 6FA fire-safe certification.",
          zh: "交付 48 台 DN150–DN300 Class 600 固定球阀，全部通过 API 6FA 防火测试验证。",
        },
        outcome: {
          en: "Zero leakage recorded during witness hydrostatic tests at 1.5x rated pressure.",
          zh: "1.5 倍额定压力见证水压试验全程零渗漏。",
        },
        verifiedSource: "atlas-cases-2026.pdf#p1",
        image: {
          id: "av-case-1-img",
          path: "/media/av-case-1.png",
          alt: { en: "Coastal terminal valve skid", zh: "沿海码头阀门撬装实拍" },
          width: 1200,
          height: 800,
          isHero: false,
          provenance: "original",
          usage: "case-evidence",
          verifiedSource: "atlas-cases-2026.pdf#p1",
        },
      },
    ],
  });

  const nordicHvacDossier = EnterpriseDossierSchema.parse({
    tenantId: "nordic-hvac",
    industry: "components",
    subVertical: "filtration-hvac",
    brandName: {
      en: "Nordic CleanAir Filtration",
      zh: "北欧洁净空气过滤",
      vi: "Lọc khí Sạch Nordic",
    },
    legalName: "Nordic CleanAir Filtration Equipment Co., Ltd.",
    foundedYear: 2013,
    locales: ["en", "zh", "vi"],
    defaultLocale: "en",
    domain: "https://nordic-hvac.example.com",
    valueProposition: {
      headline: {
        en: "EN 1822 H14 HEPA Modules & EC Fan Filter Units",
        zh: "EN 1822 H14 高效过滤模组与 EC 风机过滤单元",
        vi: "Mô-đun lọc HEPA H14 EN 1822 & Bộ lọc quạt EC",
      },
      subheadline: {
        en: "Individually MPPS scan-tested cleanroom filtration units with low pressure drop.",
        zh: "逐台执行 MPPS 扫描检漏的洁净室低阻力过滤单元。",
        vi: "Thiết bị lọc phòng sạch kiểm tra quét MPPS từng bộ với tổn thất áp suất thấp.",
      },
    },
    contact: {
      email: "sales@nordic-hvac.example.com",
      phone: "+86-512-5790-1120",
      addresses: [
        {
          label: "Kunshan Filtration Plant",
          countryCode: "CN",
          fullAddress: {
            en: "No. 55 Changjiang Road, Kunshan, Jiangsu, China",
            zh: "中国江苏省昆山市长江路55号",
            vi: "Số 55 Đường Trường Giang, Côn Sơn, Giang Tô, Trung Quốc",
          },
        },
      ],
    },
    trustSignals: {
      certifications: ["EN 1822", "ISO 9001:2015", "CE"],
      factoryMetrics: [
        {
          key: "scan_benches",
          label: { en: "MPPS Scan Benches", zh: "MPPS 扫描检漏台", vi: "Bàn quét MPPS" },
          value: "6",
          unit: "lines",
          verifiedSource: "nordic-catalog-2026.pdf#p2",
        },
      ],
      clientRegions: ["Europe", "Vietnam", "Singapore"],
    },
    // 故意省略 provenance（带 verifiedSource），覆盖 WP-03 legacy-verified 存量迁移规则
    heroMedia: {
      path: "/media/nh-hero.png",
      alt: {
        en: "Nordic H14 HEPA fan filter unit cleanroom array",
        zh: "北欧 H14 高效风机过滤单元洁净室阵列",
        vi: "Dàn lọc quạt HEPA H14 phòng sạch Nordic",
      },
      width: 1600,
      height: 900,
      isHero: true,
      verifiedSource: "nordic-catalog-2026.pdf#p1",
    },
    // 故意省略 provenance 与 verifiedSource，覆盖 WP-03 unknown 警告不阻断规则
    factoryMedia: [
      {
        path: "/media/nh-workshop.png",
        alt: {
          en: "Cleanroom filter pleating workshop",
          zh: "滤材折纸组装车间",
          vi: "Xưởng gấp nếp màng lọc phòng sạch",
        },
        width: 1200,
        height: 800,
        isHero: false,
      },
    ],
    categories: [
      {
        slug: "hepa-filter-units",
        names: {
          en: "HEPA & Fan Filter Units",
          zh: "高效过滤与 FFU 单元",
          vi: "Bộ lọc HEPA & FFU",
        },
      },
    ],
    products: [
      {
        slug: "nh-hepa-h14",
        sku: "NH-H14-610",
        categorySlug: "hepa-filter-units",
        names: {
          en: "NH-H14 Gel-Seal HEPA Filter",
          zh: "NH-H14 液槽密封高效过滤器",
          vi: "Bộ lọc HEPA H14 làm kín gel NH-H14",
        },
        summaries: {
          en: "610x610 mm anodized aluminum frame H14 filter delivering 99.995% MPPS efficiency at 110 Pa initial drop.",
          zh: "610x610 mm 阳极氧化铝框 H14 过滤器，MPPS 效率 99.995%，初阻力 110 Pa。",
          vi: "Khung nhôm anod 610x610 mm đạt hiệu suất MPPS 99,995% với trở lực ban đầu 110 Pa.",
        },
        specs: [
          {
            key: "efficiency",
            label: { en: "MPPS Efficiency", zh: "MPPS 过滤效率", vi: "Hiệu suất MPPS" },
            value: "99.995%",
            verifiedSource: "nordic-catalog-2026.pdf#p3",
          },
          {
            key: "initial_drop",
            label: { en: "Initial Pressure Drop", zh: "初阻力", vi: "Tổn thất áp suất đầu" },
            value: "110",
            unit: "Pa",
            verifiedSource: "nordic-catalog-2026.pdf#p3",
          },
        ],
        applications: ["Semiconductor fabs", "Pharmaceutical fill lines"],
        mediaAssets: [
          {
            path: "/media/nh-01.png",
            alt: {
              en: "NH-H14 gel-seal HEPA filter",
              zh: "NH-H14 液槽高效过滤器实拍",
              vi: "Bộ lọc HEPA H14 NH-H14",
            },
            width: 1200,
            height: 900,
            isHero: true,
            verifiedSource: "nordic-catalog-2026.pdf#p3@NH-H14-610",
          },
        ],
        faqs: [],
      },
      {
        slug: "nh-ec-ffu-1175",
        sku: "NH-FFU-1175",
        categorySlug: "hepa-filter-units",
        names: {
          en: "NH-FFU-1175 EC Fan Filter Unit",
          zh: "NH-FFU-1175 EC 直流风机过滤单元",
          vi: "Bộ lọc quạt EC NH-FFU-1175",
        },
        summaries: {
          en: "1175x575 mm brushless EC ceiling fan filter unit rated at 0.45 m/s face velocity and 48 dBA acoustic output.",
          zh: "1175x575 mm 无刷 EC 吊顶风机过滤单元，断面风速 0.45 m/s，噪音低至 48 dBA。",
          vi: "Bộ lọc quạt trần EC không chổi than 1175x575 mm, vận tốc mặt 0,45 m/s và độ ồn 48 dBA.",
        },
        specs: [
          {
            key: "face_velocity",
            label: { en: "Face Velocity", zh: "断面风速", vi: "Vận tốc gió mặt" },
            value: "0.45",
            unit: "m/s",
            verifiedSource: "nordic-catalog-2026.pdf#p5",
          },
          {
            key: "noise_level",
            label: { en: "Sound Pressure", zh: "运行噪音", vi: "Độ ồn vận hành" },
            value: "48",
            unit: "dBA",
            verifiedSource: "nordic-catalog-2026.pdf#p5",
          },
        ],
        applications: ["ISO Class 5 cleanrooms", "Optical assembly ceilings"],
        mediaAssets: [
          {
            path: "/media/nh-02.png",
            alt: {
              en: "NH-FFU-1175 EC fan filter unit",
              zh: "NH-FFU-1175 EC 风机过滤单元实拍",
              vi: "Bộ lọc quạt EC NH-FFU-1175",
            },
            width: 1200,
            height: 900,
            isHero: true,
            verifiedSource: "nordic-catalog-2026.pdf#p5@NH-FFU-1175",
          },
        ],
        faqs: [],
      },
    ],
  });

  const terraCeramicsDossier = EnterpriseDossierSchema.parse({
    tenantId: "terra-ceramics",
    industry: "general",
    brandName: { en: "Terra Architectural Slabs" },
    legalName: "Terra Sintered Stone Surfaces Ltd.",
    foundedYear: 2012,
    locales: ["en"],
    defaultLocale: "en",
    domain: "https://terra-ceramics.example.com",
    valueProposition: {
      headline: { en: "Large-Format Sintered Porcelain Slabs for Commercial Facades" },
      subheadline: {
        en: "12 mm and 20 mm rectified slabs fired at 1,240°C with ISO 10545 water absorption below 0.1%.",
      },
    },
    contact: {
      email: "trade@terra-ceramics.example.com",
      phone: "+86-757-8271-6600",
      addresses: [
        {
          label: "Foshan Kiln Facility",
          countryCode: "CN",
          fullAddress: { en: "No. 31 Nanzhuang Ceramic Avenue, Foshan, Guangdong, China" },
        },
      ],
    },
    trustSignals: {
      certifications: ["ISO 10545", "ISO 9001:2015", "CE"],
      factoryMetrics: [
        {
          key: "kiln_length",
          label: { en: "Roller Kiln Line" },
          value: "320",
          unit: "m",
          verifiedSource: "terra-catalog-2026.pdf#p2",
        },
      ],
      clientRegions: ["Australia", "United States", "United Arab Emirates"],
    },
    heroMedia: {
      id: "tc-hero",
      path: "/media/tc-hero.png",
      alt: { en: "Terra architectural sintered stone facade panels" },
      width: 1600,
      height: 900,
      isHero: true,
      provenance: "original",
      usage: "product-evidence",
      verifiedSource: "terra-catalog-2026.pdf#p1",
    },
    factoryMedia: [
      {
        id: "tc-kiln",
        path: "/media/tc-kiln.png",
        alt: { en: "Terra continuous roller kiln inspection line" },
        width: 1200,
        height: 800,
        isHero: false,
        provenance: "original",
        usage: "company-evidence",
        verifiedSource: "terra-catalog-2026.pdf#p2",
      },
    ],
    categories: [{ slug: "sintered-slabs", names: { en: "Sintered Porcelain Slabs" } }],
    products: [
      {
        slug: "tc-basalt-12",
        sku: "TC-BS12",
        categorySlug: "sintered-slabs",
        names: { en: "TC-BS12 Matte Basalt 12 mm Slab" },
        summaries: {
          en: "1600x3200 mm rectified matte basalt slab tested to R10 slip resistance for exterior ventilated cladding.",
        },
        specs: [
          {
            key: "dimensions",
            label: { en: "Slab Format" },
            value: "1600 × 3200",
            unit: "mm",
            verifiedSource: "terra-catalog-2026.pdf#p4",
          },
          {
            key: "thickness",
            label: { en: "Thickness" },
            value: "12",
            unit: "mm",
            verifiedSource: "terra-catalog-2026.pdf#p4",
          },
          {
            key: "water_absorption",
            label: { en: "Water Absorption" },
            value: "< 0.08",
            unit: "%",
            verifiedSource: "terra-catalog-2026.pdf#p4",
          },
        ],
        applications: ["Ventilated facades", "Commercial lobby flooring"],
        mediaAssets: [
          {
            id: "tc-01",
            path: "/media/tc-01.png",
            alt: { en: "TC-BS12 matte basalt sintered slab" },
            width: 1200,
            height: 900,
            isHero: true,
            provenance: "original",
            usage: "product-evidence",
            verifiedSource: "terra-catalog-2026.pdf#p4@TC-BS12",
          },
        ],
        faqs: [],
      },
      {
        slug: "tc-travertine-20",
        sku: "TC-TR20",
        categorySlug: "sintered-slabs",
        names: { en: "TC-TR20 Vein-Cut Travertine 20 mm Slab" },
        summaries: {
          en: "20 mm full-body vein-cut travertine countertop slab offering Mohs 7 scratch resistance for hospitality projects.",
        },
        specs: [
          {
            key: "dimensions",
            label: { en: "Slab Format" },
            value: "1600 × 3200",
            unit: "mm",
            verifiedSource: "terra-catalog-2026.pdf#p6",
          },
          {
            key: "thickness",
            label: { en: "Thickness" },
            value: "20",
            unit: "mm",
            verifiedSource: "terra-catalog-2026.pdf#p6",
          },
          {
            key: "mohs_hardness",
            label: { en: "Surface Hardness" },
            value: "Mohs 7",
            verifiedSource: "terra-catalog-2026.pdf#p6",
          },
        ],
        applications: ["Hotel vanities", "Commercial countertops"],
        mediaAssets: [
          {
            id: "tc-02",
            path: "/media/tc-02.png",
            alt: { en: "TC-TR20 vein-cut travertine slab" },
            width: 1200,
            height: 900,
            isHero: true,
            provenance: "original",
            usage: "product-evidence",
            verifiedSource: "terra-catalog-2026.pdf#p6@TC-TR20",
          },
        ],
        faqs: [],
      },
    ],
  });

  return [
    {
      slug: "atlas-valve",
      dossier: atlasDossier,
      blueprint: makeStandardBlueprint({ primaryColor: "#0F2940", accentColor: "#B45309" }),
      images: [
        { filename: "av-hero.png", seed: 101, width: 1600, height: 900 },
        { filename: "av-factory.png", seed: 102, width: 1200, height: 800 },
        { filename: "av-01.png", seed: 103, width: 1200, height: 900 },
        { filename: "av-02.png", seed: 104, width: 1200, height: 900 },
        { filename: "av-03.png", seed: 105, width: 1200, height: 900 },
        { filename: "av-case-1.png", seed: 106, width: 1200, height: 800 },
      ],
    },
    {
      slug: "llm-live-robotics",
      dossier: roboticsDossier,
      blueprint: makeStandardBlueprint({ primaryColor: "#102C3C", accentColor: "#C13922" }),
      images: [
        { filename: "kr-hero.png", seed: 201, width: 1600, height: 900 },
        { filename: "kr-factory.png", seed: 202, width: 1200, height: 800 },
        { filename: "kr-60.png", seed: 203, width: 1200, height: 900 },
        { filename: "kr-120.png", seed: 204, width: 1200, height: 900 },
        { filename: "kr-20p.png", seed: 205, width: 1200, height: 900 },
        { filename: "kr-case-1.png", seed: 206, width: 1200, height: 800 },
      ],
    },
    {
      slug: "lumen-optics",
      dossier: lumenDossier,
      blueprint: makeStandardBlueprint({ primaryColor: "#1E293B", accentColor: "#0369A1" }),
      images: [],
    },
    {
      slug: "nordic-hvac",
      dossier: nordicHvacDossier,
      blueprint: makeStandardBlueprint({ primaryColor: "#134E4A", accentColor: "#0F766E" }),
      images: [
        { filename: "nh-hero.png", seed: 301, width: 1600, height: 900 },
        { filename: "nh-workshop.png", seed: 302, width: 1200, height: 800 },
        { filename: "nh-01.png", seed: 303, width: 1200, height: 900 },
        { filename: "nh-02.png", seed: 304, width: 1200, height: 900 },
      ],
    },
    {
      slug: "terra-ceramics",
      dossier: terraCeramicsDossier,
      blueprint: makeStandardBlueprint({ primaryColor: "#292524", accentColor: "#9A3412" }),
      images: [
        { filename: "tc-hero.png", seed: 401, width: 1600, height: 900 },
        { filename: "tc-kiln.png", seed: 402, width: 1200, height: 800 },
        { filename: "tc-01.png", seed: 403, width: 1200, height: 900 },
        { filename: "tc-02.png", seed: 404, width: 1200, height: 900 },
      ],
    },
    {
      slug: "verve-knitwear",
      dossier: verveDossier,
      blueprint: makeStandardBlueprint({
        primaryColor: "#2C221E",
        accentColor: "#9F4A36",
        headingFont: "Cormorant Garamond",
        bodyFont: "Inter",
        homeSections: [
          "HeroMetricsBlock",
          "ProductShowcaseGridBlock",
          "CategoryMatrixBlock",
          "FactoryProofGalleryBlock",
          "ComparisonMatrixBlock",
          "BuyerFaqAccordionBlock",
          "RfqInquiryFormBlock",
        ],
      }),
      images: [
        { filename: "vk-hero.png", seed: 501, width: 1600, height: 900 },
        { filename: "vk-atelier.png", seed: 502, width: 1200, height: 800 },
        { filename: "vk-01.png", seed: 503, width: 1200, height: 1500 },
        { filename: "vk-02.png", seed: 504, width: 1200, height: 1500 },
        { filename: "vk-03.png", seed: 505, width: 1200, height: 1500 },
        { filename: "vk-04.png", seed: 506, width: 1200, height: 1500 },
      ],
    },
  ];
}

/**
 * 在隔离临时根目录中物化全部 6 套标准工作区（dossier、blueprint、真实位图、site.json 与 sitemap.xml），
 * 返回只读加载器与销毁句柄，供 WP-01 ~ WP-11 套件零外部依赖复用。
 */
export function createWpWorkspaceFixtures(): WpWorkspaceFixtureSuite {
  const root = mkdtempSync(join(tmpdir(), "sf-wp-fixtures-"));
  const engine = new SiteGeneratorEngine();
  const specs = buildSyntheticWorkspaceSpecs();
  const materialized = new Map<WpStandardWorkspaceSlug, WpLoadedWorkspace>();

  for (const spec of specs) {
    const paths = resolveTenantWorkspacePaths(root, spec.slug);
    mkdirSync(paths.dossierDir, { recursive: true });
    mkdirSync(paths.rawMediaDir, { recursive: true });
    mkdirSync(paths.sitePublicMediaDir, { recursive: true });
    mkdirSync(join(paths.siteDir, "src", "data"), { recursive: true });
    mkdirSync(join(paths.siteDir, "public"), { recursive: true });

    for (const img of spec.images) {
      const bytes = createValidTestPng(img.seed, img.width, img.height);
      writeFileSync(join(paths.rawMediaDir, img.filename), bytes);
      writeFileSync(join(paths.sitePublicMediaDir, img.filename), bytes);
    }

    const compiled = CompiledTenantSiteSchema.parse(
      engine.compileSiteManifest(structuredClone(spec.dossier), structuredClone(spec.blueprint))
    );
    const sitemapXml = engine.generateSitemapXml(compiled);

    writeFileSync(paths.dossierFile, JSON.stringify(spec.dossier, null, 2), "utf8");
    writeFileSync(paths.blueprintFile, JSON.stringify(spec.blueprint, null, 2), "utf8");
    writeFileSync(paths.siteCompiledJsonFile, JSON.stringify(compiled, null, 2), "utf8");
    writeFileSync(join(paths.siteDir, "public", "sitemap.xml"), sitemapXml, "utf8");

    materialized.set(spec.slug, {
      slug: spec.slug,
      root,
      paths,
      dossier: spec.dossier,
      blueprint: spec.blueprint,
      site: compiled,
    });
  }

  return {
    root,
    slugs: WP_STANDARD_WORKSPACE_SLUGS,
    load(slug: WpStandardWorkspaceSlug): WpLoadedWorkspace {
      const entry = materialized.get(slug);
      if (!entry) {
        throw new Error(`未知的标准工作区测试夹具：${slug}`);
      }
      return {
        slug: entry.slug,
        root: entry.root,
        paths: entry.paths,
        dossier: structuredClone(entry.dossier),
        blueprint: structuredClone(entry.blueprint),
        site: structuredClone(entry.site),
      };
    },
    cleanup() {
      rmSync(root, { recursive: true, force: true });
    },
  };
}
