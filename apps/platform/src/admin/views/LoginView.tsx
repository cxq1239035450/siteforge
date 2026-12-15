"use client";

import React from "react";
import { Button, Checkbox, Form, Input, message } from "antd";
import { LockOutlined, UserOutlined } from "@ant-design/icons";
import type { LoginParams, LoginResult } from "@siteforge/contracts";
import { loginAdmin, setStoredToken } from "../api";

interface LoginFormValues extends LoginParams {
  remember: boolean;
}

interface LoginViewProps {
  onSuccess: (result: LoginResult) => void;
}

/** 渲染通透浅色企业 SaaS 风格的分屏管理控制台登录页。 */
export function LoginView({ onSuccess }: LoginViewProps) {
  const [form] = Form.useForm<LoginFormValues>();
  const [messageApi, contextHolder] = message.useMessage();
  const [submitting, setSubmitting] = React.useState(false);

  /** 提交账号凭据并在验证通过后建立后台管理会话。 */
  const handleFinish = async (values: LoginFormValues) => {
    try {
      setSubmitting(true);
      const result = await loginAdmin({
        username: values.username,
        password: values.password,
      });
      setStoredToken(result.access_token);
      messageApi.success("登录成功");
      onSuccess(result);
    } catch (error) {
      messageApi.error(
        error instanceof Error
          ? error.message
          : "登录失败，请检查账号和服务状态"
      );
    } finally {
      setSubmitting(false);
    }
  };

  /** 快速填入本地演示管理员或租户子账号凭据以方便验证权限隔离。 */
  const fillDemoAccount = (username: string, password: string) => {
    form.setFieldsValue({ username, password });
  };

  return (
    <div id="loginPage">
      {contextHolder}
      <section className="login-intro">
        <div className="login-intro-content">
          <div className="login-brand-row">
            <div className="login-logo">SF</div>
            <p className="login-kicker">SITEFORGE ENTERPRISE FACTORY</p>
          </div>

          <h1>一个工作台，构建并运维全部企业多语种独立站。</h1>
          <p className="login-summary">
            基于参考站蓝图与企业单一事实档案自动编译 SSR 多语言独立站，内置 6 层 SEO &amp;
            GEO 审计、无人值守死链/互链巡检与请求级租户权限隔离。
          </p>

          <div className="login-showcase-stack">
            <div className="login-showcase-card">
              <span className="login-showcase-tag">SSOT DOSSIER</span>
              <strong>防幻觉事实库</strong>
              <span>每项技术参数均绑定原始手册页码或录入行号锚点</span>
            </div>
            <div className="login-showcase-card">
              <span className="login-showcase-tag">6-LAYER GEO</span>
              <strong>搜索与 AI 引用审计</strong>
              <span>交叉核对 Hreflang、片段抽取度与 JSON-LD 一致性</span>
            </div>
            <div className="login-showcase-card">
              <span className="login-showcase-tag">DUAL DELIVERY</span>
              <strong>集群托管 + 单站导出</strong>
              <span>支持多租户动态路由托管及一键剥离独立工程仓库</span>
            </div>
          </div>
        </div>
      </section>

      <section className="login-form-panel">
        <div className="login-card">
          <div className="login-card-header">
            <span>总管理端 · 租户工作台</span>
            <h2>登录控制台</h2>
            <p>使用管理员或已授权的租户运营账号继续</p>
          </div>

          <Form<LoginFormValues>
            form={form}
            name="siteforge-admin-login"
            layout="vertical"
            initialValues={{ username: "", password: "", remember: true }}
            onFinish={handleFinish}
            autoComplete="off"
            size="large"
            requiredMark={false}
          >
            <Form.Item
              label="登录账号"
              name="username"
              rules={[{ required: true, message: "请输入登录账号" }]}
            >
              <Input
                prefix={<UserOutlined style={{ color: "#94a3b8" }} />}
                placeholder="管理员或租户子账号"
                autoComplete="username"
              />
            </Form.Item>

            <Form.Item
              label="登录密码"
              name="password"
              rules={[{ required: true, message: "请输入登录密码" }]}
            >
              <Input.Password
                prefix={<LockOutlined style={{ color: "#94a3b8" }} />}
                placeholder="输入账号密码"
                autoComplete="current-password"
              />
            </Form.Item>

            <Form.Item
              name="remember"
              valuePropName="checked"
              style={{ marginBottom: 18 }}
            >
              <Checkbox>保持当前浏览器会话</Checkbox>
            </Form.Item>

            <Button
              type="primary"
              htmlType="submit"
              loading={submitting}
              className="login-button"
            >
              进入工作台
            </Button>
          </Form>

          <div className="login-demo-box">
            <div className="login-demo-title">
              本地初始化验证账号（点击填入 · 服务端实时校验边界）
            </div>
            <div className="login-demo-grid">
              <button
                type="button"
                className="login-demo-btn"
                style={{ gridColumn: "1 / -1" }}
                onClick={() => fillDemoAccount("admin", "SiteForge@2026")}
              >
                <strong>超级管理员</strong>
                <span>admin · 全局管理全部企业工作区</span>
              </button>
              <button
                type="button"
                className="login-demo-btn"
                onClick={() => fillDemoAccount("demo_operator", "Tenant@2026")}
              >
                <strong>艾派克子账号</strong>
                <span>demo_operator · 仅艾派克</span>
              </button>
              <button
                type="button"
                className="login-demo-btn"
                onClick={() => fillDemoAccount("huachen_ops", "Huachen@2026")}
              >
                <strong>华辰激光子账号</strong>
                <span>huachen_ops · 仅华辰激光</span>
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
