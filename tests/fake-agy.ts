/**
 * @file AGY CLI 子进程替身
 * @description 模拟 `agy --mode plan --sandbox --disable-slash-commands --output-format json --print <prompt>`
 * 与 `agy login --status`，不启动真实进程，支持校验 `--json-schema`、`--add-dir` 图片与超长提示词暂存文件。
 */
import { EventEmitter } from "node:events";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { PassThrough } from "node:stream";

export interface FakeAgyRun {
  command: string;
  args: string[];
  options: { cwd?: string; env?: NodeJS.ProcessEnv };
  prompt: string;
  /** 若长提示词被暂存到 `--add-dir` 的 task-prompt.md 中，此处同时展开完整文本以便测试断言。 */
  resolvedPrompt: string;
  schemaFile?: string;
  addDirs: string[];
  stagedImages: string[];
}

export interface FakeAgyResult {
  code?: number;
  stderr?: string;
  /** 原始标准输出文本；未指定时按 envelope / structuredOutput / response 自动构造 AGY JSON 信封。 */
  stdout?: string;
  envelope?: Record<string, unknown>;
  structuredOutput?: unknown;
  response?: string;
  conversationId?: string;
}

export type FakeAgyReply = (run: FakeAgyRun) => FakeAgyResult | Promise<FakeAgyResult>;

class FakeAgyChild extends EventEmitter {
  stdin = new PassThrough();
  stdout = new PassThrough();
  stderr = new PassThrough();
  pid = 4242;
  exitCode: number | null = null;
  signalCode: NodeJS.Signals | null = null;
  kill() {
    this.signalCode = "SIGKILL";
    return true;
  }
}

/** 收集所有同名参数值（如多个 `--add-dir`）。 */
function allFlagValues(args: string[], flag: string): string[] {
  const values: string[] = [];
  for (let i = 0; i < args.length - 1; i++) {
    if (args[i] === flag) values.push(args[i + 1]);
  }
  return values;
}

/** 从暂存目录中解析超长提示词文件与附带图片文件列表。 */
function inspectAddDirs(addDirs: string[], inlinePrompt: string): {
  resolvedPrompt: string;
  stagedImages: string[];
} {
  let resolvedPrompt = inlinePrompt;
  const stagedImages: string[] = [];
  for (const dir of addDirs) {
    if (!existsSync(dir)) continue;
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (entry === "task-prompt.md" || entry === "forge-prompt.md") {
        resolvedPrompt = readFileSync(full, "utf8");
      } else if (/\.(?:jpg|png|webp)$/i.test(entry)) {
        stagedImages.push(full);
      }
    }
  }
  return { resolvedPrompt, stagedImages };
}

/** 生成可注入 `child_process.spawn` 的 AGY CLI 替身。 */
export function fakeAgySpawn(reply: FakeAgyReply, runs: FakeAgyRun[], loginCode = 0) {
  return (command: string, args: string[], options: FakeAgyRun["options"] = {}) => {
    const child = new FakeAgyChild();
    const close = (code: number) =>
      setTimeout(() => {
        child.stdout.end();
        child.stderr.end();
        child.exitCode = code;
        child.emit("close", code);
      }, 2);

    if (command === "taskkill") {
      close(0);
      return child;
    }

    if (args[0] === "login") {
      runs.push({
        command,
        args,
        options,
        prompt: "",
        resolvedPrompt: "",
        addDirs: [],
        stagedImages: [],
      });
      close(loginCode);
      return child;
    }

    const at = (flag: string) => {
      const index = args.indexOf(flag);
      return index >= 0 ? args[index + 1] : undefined;
    };

    const runTask = async () => {
      try {
        const addDirs = allFlagValues(args, "--add-dir");
        const prompt = at("--print") ?? "";
        const { resolvedPrompt, stagedImages } = inspectAddDirs(addDirs, prompt);
        const run: FakeAgyRun = {
          command,
          args,
          options,
          prompt,
          resolvedPrompt,
          schemaFile: at("--json-schema"),
          addDirs,
          stagedImages,
        };
        runs.push(run);
        const result = await reply(run);
        if (child.signalCode) return;

        let stdoutText = result.stdout;
        if (stdoutText === undefined && (result.envelope || result.structuredOutput !== undefined || result.response !== undefined)) {
          const envelope = result.envelope ?? {
            conversation_id: result.conversationId ?? "conv-fake-0001",
            status: "SUCCESS",
            ...(result.structuredOutput !== undefined ? { structured_output: result.structuredOutput } : {}),
            ...(result.response !== undefined ? { response: result.response } : {}),
          };
          stdoutText = JSON.stringify(envelope);
        }

        if (stdoutText !== undefined) child.stdout.write(stdoutText);
        if (result.stderr) child.stderr.write(result.stderr);
        close(result.code ?? 0);
      } catch (err) {
        if (child.signalCode) return;
        child.stderr.write(String(err));
        close(1);
      }
    };

    child.stdin.on("finish", () => {
      void runTask();
    });
    return child;
  };
}
