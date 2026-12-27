import type { CompiledPage, PageType } from "@siteforge/contracts";
import type { PageCompileContext } from "./context";
import { aboutPage } from "./pages/about";
import { articleDetailPage, articlesListPage } from "./pages/article";
import { categoryPage } from "./pages/category";
import { contactPage } from "./pages/contact";
import { faqPage } from "./pages/faq";
import { homePage } from "./pages/home";
import { industryFeaturePage } from "./pages/industry-feature";
import { productPage } from "./pages/product";

/** 单一页面类型的编译模块：只读上下文，返回该语言下此类型的全部页面。 */
export interface PageCompiler {
  pageType: PageType;
  compile(ctx: PageCompileContext): CompiledPage[];
}

/** 页面编译顺序即输出顺序；新增页面类型只需在此注册模块。 */
export const PAGE_COMPILERS: readonly PageCompiler[] = [
  homePage,
  categoryPage,
  productPage,
  aboutPage,
  faqPage,
  industryFeaturePage,
  articlesListPage,
  articleDetailPage,
  contactPage,
];
