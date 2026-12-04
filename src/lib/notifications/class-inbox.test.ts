import { afterEach, describe, expect, it } from "vitest";

import {
  CLASS_INBOX_DEFAULT_TITLE,
  CLASS_INBOX_ORIGIN,
  CLASS_INBOX_SECRET_HEADER,
  CLASS_INBOX_WEBHOOK_SECRET_ENV,
  CLASS_INBOX_WEBHOOKS_ENABLED_ENV,
  CLASS_INBOX_WEBHOOKS_ENV,
  classInboxEnabled,
  classInboxLink,
  classInboxPayload,
  readClassInboxConfig,
} from "./class-inbox";

/**
 * The n8n class workflow ("Get Ask Sunny alerts in your inbox") accepts a POST
 * whose body is title, link, kind, and created_at, and whose header
 * `x-class-secret` equals the class secret. Invented addresses and URLs only.
 */

const SECRET = "test-class-secret";
const ROWAN = "rowan.hale@example.test";
const SAGE = "sage.brook@example.test";
const ROWAN_URL = "https://hooks.example.test/class/rowan-path";
const SAGE_URL = "https://hooks.example.test/class/sage-path";

afterEach(() => {
  delete process.env[CLASS_INBOX_WEBHOOKS_ENABLED_ENV];
  delete process.env[CLASS_INBOX_WEBHOOK_SECRET_ENV];
  delete process.env[CLASS_INBOX_WEBHOOKS_ENV];
});

describe("the class inbox switch and map", () => {
  it("is off unless the switch is 1, true, yes, or on", () => {
    expect(classInboxEnabled({})).toBe(false);
    for (const off of ["", "0", "false", "no", "off", "enabled"]) expect(classInboxEnabled({ [CLASS_INBOX_WEBHOOKS_ENABLED_ENV]: off })).toBe(false);
    for (const on of ["1", "true", "TRUE", " yes ", "on"]) expect(classInboxEnabled({ [CLASS_INBOX_WEBHOOKS_ENABLED_ENV]: on })).toBe(true);
  });

  it("reads email=url pairs, ignoring case, and keeps the last url for one email", () => {
    const config = readClassInboxConfig({
      [CLASS_INBOX_WEBHOOKS_ENABLED_ENV]: "on",
      [CLASS_INBOX_WEBHOOK_SECRET_ENV]: `  ${SECRET}  `,
      [CLASS_INBOX_WEBHOOKS_ENV]: ` ${ROWAN.toUpperCase()}=${ROWAN_URL} , not-an-email=https://hooks.example.test/no , ${SAGE}=http://hooks.example.test/plain \n ${ROWAN}=https://hooks.example.test/class/rowan-later?x=1 `,
    });
    expect(config.enabled).toBe(true);
    expect(config.secret).toBe(SECRET);
    expect(config.mapUnreadable).toBe(false);
    expect(config.rejected).toBe(2);
    expect(config.webhooks.has(SAGE)).toBe(false);
    expect(config.webhooks.get(ROWAN)).toBe("https://hooks.example.test/class/rowan-later?x=1");
  });

  it("drops a url that carries a username or password, so the secret is not sent beside another secret", () => {
    const config = readClassInboxConfig({
      [CLASS_INBOX_WEBHOOKS_ENV]: `${ROWAN}=https://user:pass@hooks.example.test/class/rowan-path, ${SAGE}=${SAGE_URL}`,
    });
    expect([...config.webhooks.keys()]).toEqual([SAGE]);
    expect(config.rejected).toBe(1);
  });

  it("reads a JSON object the same way, and a broken object posts nobody", () => {
    const config = readClassInboxConfig({
      [CLASS_INBOX_WEBHOOKS_ENV]: JSON.stringify({ [ROWAN.toUpperCase()]: ROWAN_URL, "not-an-email": SAGE_URL, [SAGE]: "http://hooks.example.test/plain" }),
    });
    expect(config.webhooks.get(ROWAN)).toBe(ROWAN_URL);
    expect(config.rejected).toBe(2);

    const broken = readClassInboxConfig({ [CLASS_INBOX_WEBHOOKS_ENV]: "{not json" });
    expect(broken.mapUnreadable).toBe(true);
    expect(broken.webhooks.size).toBe(0);
  });

  it("a secret with a line break is treated as unset", () => {
    expect(readClassInboxConfig({ [CLASS_INBOX_WEBHOOK_SECRET_ENV]: `${SECRET}\nX-Another: 1` }).secret).toBeNull();
    expect(readClassInboxConfig({}).secret).toBeNull();
  });

  it("the header the class checks is x-class-secret", () => {
    expect(CLASS_INBOX_SECRET_HEADER).toBe("x-class-secret");
  });
});

describe("the four fields the class workflow receives", () => {
  it("matches the handout's sample, with an absolute link on this app", () => {
    expect(
      classInboxPayload({
        title: "Approval needed",
        href: "/notifications",
        kind: "form_hr_approval_request",
        createdAt: "2026-11-28T04:10:00.000Z",
      }),
    ).toEqual({
      title: "Approval needed",
      link: "https://ask-sunny.vercel.app/notifications",
      kind: "form_hr_approval_request",
      created_at: "2026-11-28T04:10:00.000Z",
    });
    expect(CLASS_INBOX_ORIGIN).toBe("https://ask-sunny.vercel.app");
  });

  it("uses the bell's own path, and a blank title becomes New notification", () => {
    expect(classInboxLink("/forms/monitoring?view=hr")).toBe("https://ask-sunny.vercel.app/forms/monitoring?view=hr");
    expect(classInboxPayload({ title: "   ", href: null, kind: "ops_alert", createdAt: "2026-11-28T04:10:00.000Z" })).toMatchObject({
      title: CLASS_INBOX_DEFAULT_TITLE,
      link: "https://ask-sunny.vercel.app/notifications",
    });
  });

  it("never puts another site in the link", () => {
    expect(classInboxLink("https://evil.example/steal")).toBe("https://ask-sunny.vercel.app/notifications");
    expect(classInboxLink("//evil.example/steal")).toBe("https://ask-sunny.vercel.app/notifications");
  });
});
