import { domAnimation } from "motion/react";

/**
 * 异步按需加载的 Motion 轻量 DOM 动效特征集（仅包含基础变换/透明度/视口触发，不含重型拖拽与布局引擎）。
 * 严禁在顶层业务组件静态 import 本文件；必须由 LazyMotion 的异步 features() 回调按需拉取独立 chunk。
 */
export default domAnimation;
