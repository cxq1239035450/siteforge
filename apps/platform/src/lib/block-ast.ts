import ts from "typescript";
import { ForgedLayoutSchema, type ForgedLayout } from "@siteforge/contracts";

const tags = {
  name: "<h3>{item.name}</h3>",
  detail: "<p>{item.detail}</p>",
  image: "<img src={item.image} alt={item.name}/>",
  link: "<a href={item.href}>{props.data.linkLabel}</a>",
};

/** 提供可被完整识别的展示语法，返回的源代码从不进入执行环境。 */
export function blockTemplate(variant = "article", fields: Array<keyof typeof tags> = ["image", "name", "detail", "link"]) {
  return 'import styles from "./CustomBlock.module.css";\n' +
    'export default function CustomBlock(props: Props) { return <section className={styles.shell}><h2>{props.data.title}</h2>' +
    '<div className={styles.grid}>{props.data.items.map(item => <' + variant +
    ' key={item.id} className={styles.card}>' + fields.map(field => tags[field]).join("") +
    '</' + variant + '>)}</div></section>; }';
}

export const styleTemplate = ".shell{text-align:left}.grid{grid-template-columns:repeat(3,1fr);gap:24px}.card{padding:20px;border-radius:12px;border-top:4px solid #245776}";

/** 对组件做无模块解析的严格类型检查，不访问文件系统或加载任何插件。 */
function checkTypes(file: ts.SourceFile) {
  const globals = ts.createSourceFile("types.d.ts", [
    "interface Boolean {} interface Function {} interface IArguments {} interface Number {} interface Object {} interface RegExp {} interface String {}",
    "interface Array<T> { length: number; map<U>(cb: (value: T) => U): U[] }",
    "interface ReadonlyArray<T> { readonly length: number; map<U>(cb: (value: T) => U): U[] }",
    "interface Props { readonly data: {readonly title: string;readonly linkLabel:string;readonly items:readonly {id:string;name:string;detail:string;image?:string;href?:string}[]} }",
    'declare module "*.module.css" {const styles: {shell:string;card:string;grid:string};export default styles}',
    "declare namespace JSX { interface IntrinsicElements { [tag: string]: object } }",
  ].join("\n"), ts.ScriptTarget.Latest);
  const program = ts.createProgram([file.fileName, globals.fileName], {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.Preserve,
    noEmit: true, strict: true, noLib: true, noResolve: true, types: [],
  }, {
    getSourceFile: name => name === file.fileName ? file : name === globals.fileName ? globals : undefined,
    fileExists: name => name === file.fileName || name === globals.fileName, readFile: () => undefined,
    getDefaultLibFileName: () => "", writeFile: () => undefined, getCurrentDirectory: () => "",
    getCanonicalFileName: name => name, useCaseSensitiveFileNames: () => true, getNewLine: () => "\n",
  });
  const issue = [...program.getSyntacticDiagnostics(), ...program.getSemanticDiagnostics()][0];
  if (issue) throw new Error("区块类型检查未通过 TS" + issue.code);
}

/** 逐节点确认允许的 TSX 子树。额外语句、事件、属性、导入、文本及调用一律不接受。 */
export function scanBlockAst(source: string, css: string, binding: ForgedLayout["binding"]): ForgedLayout {
  if (source.length > 6000 || css.length > 1000 || /@ts-|\/\*|\/\//.test(source)) throw new Error("组件包含注释或超出限制");
  const parse = (text: string) => ts.createSourceFile("CustomBlock.tsx", text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const file = parse(source);
  const fields: ForgedLayout["fields"] = [];
  let variant = "";
  const visit = (node: ts.Node, depth: number) => {
    if (depth > 40) throw new Error("组件嵌套过深");
    if (ts.isJsxElement(node) && ["article", "figure", "blockquote"].includes(node.openingElement.tagName.getText(file))) {
      variant = node.openingElement.tagName.getText(file);
      for (const child of node.children) {
        if (ts.isJsxText(child) && !child.text.trim()) continue;
        const field = (Object.keys(tags) as Array<keyof typeof tags>).find(k => child.getText(file).replace(/\s/g, "") === tags[k].replace(/\s/g, ""));
        if (!field) throw new Error("只允许核验字段，不允许写死文案或插入表达式");
        fields.push(field);
      }
    }
    ts.forEachChild(node, child => visit(child, depth + 1));
  };
  visit(file, 0);
  if (!variant || !fields.length) throw new Error("缺少允许的卡片节点");
  const signature = (root: ts.SourceFile) => {
    const tokens: Array<string | number> = [];
    const collect = (n: ts.Node) => {
      if (ts.isJsxText(n) && !n.text.trim()) return;
      tokens.push(n.kind);
      if (ts.isStringLiteral(n)) tokens.push(n.text);
      else if (ts.isIdentifier(n) || ts.isJsxText(n)) tokens.push(n.getText(root));
      ts.forEachChild(n, collect);
      tokens.push(-1);
    };
    collect(root);
    return JSON.stringify(tokens);
  };
  if (signature(file) !== signature(parse(blockTemplate(variant, fields)))) throw new Error("TSX 超出只读展示语法");
  checkTypes(file);
  const styles = /^\.shell\{text-align:(left|center|right);?\}\.grid\{grid-template-columns:repeat\(([1-4]),1fr\);gap:(\d+)px;?\}\.card\{padding:(\d+)px;border-radius:(\d+)px;border-top:4pxsolid(#[0-9a-fA-F]{6});?\}$/.exec(css.replace(/\s/g, ""));
  if (!styles) throw new Error("CSS 只允许调整模板中的列数、间距、圆角、对齐与强调色");
  return ForgedLayoutSchema.parse({ binding, variant, fields, align: styles[1], columns: Number(styles[2]), gap: Number(styles[3]),
    padding: Number(styles[4]), radius: Number(styles[5]), accent: styles[6] });
}
