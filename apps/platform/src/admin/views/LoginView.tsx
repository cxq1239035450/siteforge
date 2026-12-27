"use client";

import React from "react";
import { Button, Checkbox, Form, Input, message, type InputRef } from "antd";
import { LockOutlined, UserOutlined } from "@ant-design/icons";
import type { LoginParams, LoginResult } from "@siteforge/contracts";
import { loginAdmin } from "../api";

interface LoginFormValues extends LoginParams {
  remember: boolean;
}

interface LoginViewProps {
  onSuccess: (result: LoginResult) => void;
}

const SHOW_DEMO_ACCOUNTS = process.env.NODE_ENV !== "production";

/** 渲染通透浅色企业 SaaS 风格的分屏管理控制台登录页。 */
export function LoginView({ onSuccess }: LoginViewProps) {
  const [form] = Form.useForm<LoginFormValues>();
  const passwordField = React.useRef<InputRef>(null);
  const [messageApi, contextHolder] = message.useMessage();
  const [submitting, setSubmitting] = React.useState(false);

  /** 提交账号凭据并在验证通过后按勾选策略持久化登录会话。 */
  const handleFinish = async (values: LoginFormValues) => {
    try {
      setSubmitting(true);
      const result = await loginAdmin({
        username: values.username.trim(),
        password: values.password,
        remember: Boolean(values.remember),
      });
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

  /** 切换账号时清空上一个密码，实际凭据由用户或密码管理器填写。 */
  const fillDemoAccount = (username: string) => {
    form.setFieldsValue({ username, password: "" });
    passwordField.current?.focus();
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
            统一管理企业多语种独立站、客户询盘跟进、产品资料核验、搜索与 AI
            引用体检以及自动问答维护，按账号角色严格隔离各企业数据。
          </p>

          <div className="login-showcase-stack">
            <div className="login-showcase-card">
              <span className="login-showcase-tag">企业事实库</span>
              <strong>参数溯源可核对</strong>
              <span>每项产品参数与企业资质均保留原始资料出处</span>
            </div>
            <div className="login-showcase-card">
              <span className="login-showcase-tag">搜索与 AI 体检</span>
              <strong>6 层 SEO/GEO 诊断</strong>
              <span>一键核查多语种互链、页面结构与引用友好度</span>
            </div>
            <div className="login-showcase-card">
              <span className="login-showcase-tag">运营闭环</span>
              <strong>询盘到内容持续增长</strong>
              <span>买家询盘可一键转为待审 FAQ，审核后同步上线</span>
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
            size="large"
            requiredMark={false}
          >
            <Form.Item
              label="登录账号"
              name="username"
              rules={[
                { required: true, message: "请输入登录账号" },
                { min: 2, message: "登录账号至少 2 个字符" },
              ]}
            >
              <Input
                prefix={<UserOutlined style={{ color: "#94a3b8" }} />}
                placeholder="管理员或租户运营账号"
                autoComplete="username"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
              />
            </Form.Item>

            <Form.Item
              label="登录密码"
              name="password"
              rules={[
                { required: true, message: "请输入登录密码" },
                { min: 6, message: "登录密码至少 6 位" },
              ]}
            >
              <Input.Password
                ref={passwordField}
                prefix={<LockOutlined style={{ color: "#94a3b8" }} />}
                placeholder="请输入账号密码"
                autoComplete="current-password"
              />
            </Form.Item>

            <Form.Item
              name="remember"
              valuePropName="checked"
              style={{ marginBottom: 18 }}
            >
              <Checkbox>保持登录状态（取消勾选则仅限当前浏览器会话）</Checkbox>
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

          {SHOW_DEMO_ACCOUNTS ? (
            <div className="login-demo-box">
              <div className="login-demo-title">
                开发环境快捷选账号 · 选中后请输入当前密码
              </div>
              <div className="login-demo-grid">
                <button
                  type="button"
                  className="login-demo-btn"
                  style={{ gridColumn: "1 / -1" }}
                  onClick={() => fillDemoAccount("admin")}
                >
                  <strong>超级管理员</strong>
                  <span>admin · 全局管理全部企业站点</span>
                </button>
                <button
                  type="button"
                  className="login-demo-btn"
                  onClick={() => fillDemoAccount("demo_operator")}
                >
                  <strong>艾派克子账号</strong>
                  <span>demo_operator · 仅限已授权站点</span>
                </button>
                <button
                  type="button"
                  className="login-demo-btn"
                  onClick={() => fillDemoAccount("huachen_ops")}
                >
                  <strong>华辰激光子账号</strong>
                  <span>huachen_ops · 仅限已授权站点</span>
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </section>
    </div>
  );
}
