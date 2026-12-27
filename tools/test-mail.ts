/** 仅在回环地址运行临时 SMTP 接收器。使用临时证书和虚构邮箱，不连接第三方邮件服务。 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TLSSocket, createSecureContext, setDefaultCACertificates } from "node:tls";
import { sendInquiryNotice } from "../apps/platform/src/lib/inquiry-mail";

const dir = mkdtempSync(join(tmpdir(), "sf-mail-test-"));
const cert = join(dir, "test.crt");
const key = join(dir, "test.key");
const sessions = new Set<Socket>();
const deliveries: { to: string; id: string; encrypted: boolean }[] = [];
const server = createServer();
let refuseUpgrade = false;

/** 只模拟 EHLO、STARTTLS、单一认证和单一收件人，不记录认证字符串或邮件正文。 */
function handle(stream: Socket, tls: boolean) {
  sessions.add(stream);
  stream.on("error", () => stream.destroy());
  stream.on("close", () => sessions.delete(stream));
  let reading = false;
  let to = "";
  let id = "";
  let raw = "";
  const onData = (chunk: Buffer) => {
    raw += chunk.toString("utf8");
    let pos: number;
    while ((pos = raw.indexOf("\r\n")) >= 0) {
      const line = raw.slice(0, pos);
      raw = raw.slice(pos + 2);
      if (reading) {
        if (line === ".") {
          deliveries.push({ to, id, encrypted: tls });
          reading = false;
          stream.write("250 2.0.0 Accepted\r\n");
        } else if (/^message-id:/i.test(line)) id = line.split("<")[1]?.split("@")[0] ?? "";
      } else if (line.startsWith("EHLO ")) {
        stream.write("250-fixture.local\r\n" + (tls ? "250 AUTH PLAIN\r\n" : "250 STARTTLS\r\n"));
      } else if (line === "STARTTLS" && !tls) {
        if (refuseUpgrade) { stream.end("454 TLS unavailable\r\n"); return; }
        stream.off("data", onData);
        stream.write("220 2.0.0 Start TLS\r\n");
        const secure = new TLSSocket(stream, { isServer: true,
          secureContext: createSecureContext({ cert: readFileSync(cert), key: readFileSync(key) }) });
        handle(secure, true);
        return;
      } else if (!tls) {
        stream.end("530 STARTTLS required\r\n");
      } else if (line.startsWith("AUTH PLAIN ")) stream.write("235 2.7.0 Authenticated\r\n");
      else if (line.startsWith("MAIL FROM:")) stream.write("250 OK\r\n");
      else if (line.startsWith("RCPT TO:")) {
        to = line.split("<")[1]?.split(">")[0] ?? "";
        stream.write("250 OK\r\n");
      } else if (line === "DATA") {
        reading = true;
        stream.write("354 End with dot\r\n");
      } else if (line === "QUIT") stream.end("221 Closing\r\n");
      else stream.write("500 Unsupported\r\n");
    }
  };
  stream.on("data", onData);
  if (!tls) stream.write("220 fixture.local ESMTP\r\n");
}

try {
  execFileSync(process.env.SITEFORGE_TEST_OPENSSL || "openssl", [
    "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", cert, "-days", "1",
    "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost,IP:127.0.0.1",
  ], { windowsHide: true, stdio: "ignore", timeout: 15000 });
  // 只在这个一次性测试进程内信任本次临时证书，不修改系统信任库。
  setDefaultCACertificates([readFileSync(cert, "utf8")]);
  server.on("connection", stream => handle(stream, false));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  Object.assign(process.env, {
    SITEFORGE_SMTP_HOST: "127.0.0.1", SITEFORGE_SMTP_PORT: String(address.port), SITEFORGE_SMTP_USER: "test",
    SITEFORGE_SMTP_PASS: randomUUID(), SITEFORGE_SMTP_FROM: "sender@example.invalid",
    SITEFORGE_TEST_INBOX: "probes@example.invalid", SITEFORGE_MAIL_TO: '{"sample":"owner@example.invalid"}',
  });
  const id = randomUUID();
  const probe = randomUUID();
  await sendInquiryNotice("sample", id);
  await sendInquiryNotice("sample", probe, "000000");
  assert.deepEqual(deliveries, [
    { to: "owner@example.invalid", id, encrypted: true },
    { to: "probes@example.invalid", id: probe, encrypted: true },
  ]);
  refuseUpgrade = true;
  await assert.rejects(sendInquiryNotice("sample", randomUUID()));
  await assert.rejects(sendInquiryNotice("another", randomUUID()), /未配置/);
  assert.equal(deliveries.length, 2);
  console.log("本地 STARTTLS 投递、探测收件箱分离、拒绝明文降级和未知租户检查通过");
} finally {
  for (const stream of sessions) stream.destroy();
  server.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
}
