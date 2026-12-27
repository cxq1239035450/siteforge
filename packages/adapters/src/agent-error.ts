/**
 * @file 解析 Agent 公共错误
 * @description 各 Agent 适配器的错误基类。消息只含固定说明，可直接展示给管理员，不包含资料正文或凭据。
 */
export class AgentError extends Error {
  /** 仅允许在没有产生写入的只读调用中恢复，默认不重复消耗额度。 */
  constructor(message: string, readonly retryReadOnly = false) {
    super(message);
  }
}
