/**
 * @file Codex CLI 子进程替身
 * @description 模拟 `codex exec` 读取标准输入、写出最终回复文件与退出码，不启动真实进程。
 */
import { EventEmitter } from "node:events";
import { writeFileSync } from "node:fs";
import { PassThrough } from "node:stream";

export interface FakeRun {
  command: string;
  args: string[];
  options: { cwd?: string; env?: NodeJS.ProcessEnv };
  stdin: string;
  outputFile: string;
  schemaFile?: string;
}

export interface FakeResult {
  code?: number;
  stderr?: string;
  output?: string;
}

export type FakeReply = (run: FakeRun) => FakeResult | Promise<FakeResult>;

class FakeChild extends EventEmitter {
  stdin = new PassThrough();
  stderr = new PassThrough();
  pid = 4242;
  exitCode: number | null = null;
  signalCode: NodeJS.Signals | null = null;
  kill() {
    this.signalCode = "SIGKILL";
    return true;
  }
}

/** 生成可注入 spawn 的替身：exec 任务按 reply 写回复，login status 按 loginCode 退出，taskkill 立即结束。 */
export function fakeCodexSpawn(reply: FakeReply, runs: FakeRun[], loginCode = 0) {
  return (command: string, args: string[], options: FakeRun["options"] = {}) => {
    const child = new FakeChild();
    const close = (code: number) => setTimeout(() => {
      child.exitCode = code;
      child.emit("close", code);
    }, 2);
    if (command === "taskkill") {
      close(0);
      return child;
    }
    if (args[0] === "login") {
      runs.push({ command, args, options, stdin: "", outputFile: "" });
      close(loginCode);
      return child;
    }
    let input = "";
    child.stdin.setEncoding("utf8");
    child.stdin.on("data", (chunk: string) => {
      input += chunk;
    });
    child.stdin.on("end", async () => {
      const at = (flag: string) => {
        const index = args.indexOf(flag);
        return index >= 0 ? args[index + 1] : undefined;
      };
      const run: FakeRun = { command, args, options, stdin: input, outputFile: at("--output-last-message") ?? "", schemaFile: at("--output-schema") };
      runs.push(run);
      const result = await reply(run);
      if (child.signalCode) return;
      if (result.output !== undefined) writeFileSync(run.outputFile, result.output, "utf8");
      if (result.stderr) child.stderr.write(result.stderr);
      close(result.code ?? 0);
    });
    return child;
  };
}
