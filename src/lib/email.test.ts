import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { sendChampionNotification } from "@/lib/email";

const { createTransport, sendMail, sendViaResend } = vi.hoisted(() => ({
  createTransport: vi.fn(),
  sendMail: vi.fn(),
  sendViaResend: vi.fn(),
}));
vi.mock("nodemailer", () => ({ default: { createTransport } }));
vi.mock("resend", () => ({ Resend: class { emails = { send: sendViaResend }; } }));

const recipient = "winner@example.test";
const sender = "123456@qq.com";
const awardDate = "2026-12-12";
const quoteUrl = `https://example.test/login?quote=${awardDate}`;
const send = () => sendChampionNotification(recipient, "小于 < 大于", quoteUrl, { awardDate });

beforeEach(() => {
  vi.stubEnv("AIW_CHAMPION_QQ_EMAIL", "");
  vi.stubEnv("AIW_CHAMPION_QQ_AUTH_CODE", "");
  vi.stubEnv("RESEND_API_KEY", "fixture-only-resend-key");
  vi.stubEnv("AIW_CHAMPION_EMAIL_FROM", "爱之家 <noreply@example.test>");
  createTransport.mockReturnValue({ sendMail });
  sendMail.mockResolvedValue({ accepted: [recipient] });
  sendViaResend.mockResolvedValue({ error: null });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

it("uses QQ SMTP with TLS and the authenticated address as the sender", async () => {
  vi.stubEnv("AIW_CHAMPION_QQ_EMAIL", sender);
  vi.stubEnv("AIW_CHAMPION_QQ_AUTH_CODE", "fixture-only-auth-code");
  await send();
  expect(createTransport).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    host: "smtp.qq.com", port: 465, secure: true,
    auth: { user: sender, pass: "fixture-only-auth-code" },
  }));
  expect(sendMail).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    from: { name: "爱之家", address: sender },
    to: recipient,
    html: expect.stringContaining("小于 &lt; 大于"),
    text: expect.stringContaining(quoteUrl),
  }));
  expect(sendViaResend).not.toHaveBeenCalled();
  const message = sendMail.mock.calls[0][0];
  expect(message.subject).toContain(awardDate);
  for (const body of [message.text, message.html]) {
    expect(body).toContain(quoteUrl);
    expect(body).toContain("按获奖日期补写或修改");
    expect(body).not.toContain("只能提交一次");
  }
});

it("rejects incomplete QQ credentials without sending via a different provider", async () => {
  vi.stubEnv("AIW_CHAMPION_QQ_EMAIL", sender);
  await expect(send()).rejects.toThrow("AIW_CHAMPION_QQ_AUTH_CODE");
  expect(createTransport).not.toHaveBeenCalled();
  expect(sendViaResend).not.toHaveBeenCalled();
});

it("reports QQ authentication failure without copying provider response details", async () => {
  vi.stubEnv("AIW_CHAMPION_QQ_EMAIL", sender);
  vi.stubEnv("AIW_CHAMPION_QQ_AUTH_CODE", "fixture-only-auth-code");
  sendMail.mockRejectedValue(Object.assign(new Error("private response"), { code: "EAUTH" }));
  await expect(send()).rejects.toThrow("QQ 邮箱拒绝 SMTP 登录，请检查邮箱授权码和 SMTP 开关");
  expect(sendViaResend).not.toHaveBeenCalled();
});

it("continues using Resend when QQ SMTP is unconfigured", async () => {
  await send();
  expect(sendViaResend).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    from: "爱之家 <noreply@example.test>", to: recipient,
  }));
  expect(createTransport).not.toHaveBeenCalled();
});
