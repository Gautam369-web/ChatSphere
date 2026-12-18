import { expect, test } from "@playwright/test";

test.describe("Public smoke & regression checks", () => {
  test("login renders cleanly with no horizontal overflow or literal OTP digits", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));

    await page.goto("/login", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: /welcome back/i })).toBeVisible();
    await expect(page.getByRole("link", { name: /create an account/i })).toBeVisible();
    await expect(page.getByRole("link", { name: /forgot password/i })).toBeVisible();

    const bodyText = await page.locator("body").innerText();
    expect(bodyText).not.toContain("123456");

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    );
    expect(overflow).toBeLessThanOrEqual(2);
    expect(errors).toEqual([]);
  });

  test("register, forgot-password, and instant chat pages render without overflow", async ({ page }) => {
    for (const route of ["/register", "/forgot-password", "/instant"]) {
      await page.goto(route, { waitUntil: "domcontentloaded" });
      await expect(page.locator("body")).not.toBeEmpty();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth
      );
      expect(overflow, `${route} horizontal overflow`).toBeLessThanOrEqual(2);
    }
  });

  test("login error state does not vertically shift the Sign In button", async ({ page }) => {
    await page.goto("/login", { waitUntil: "networkidle" });
    const emailInput = page.locator("#email");
    const passwordInput = page.locator("#password");
    const submitBtn = page.getByRole("button", { name: /^sign in$/i });

    await expect(emailInput).toBeEnabled();
    const before = await submitBtn.boundingBox();
    expect(before).not.toBeNull();

    await emailInput.fill("nonexistent-e2e@example.invalid");
    await passwordInput.fill("wrong-password-123");
    await submitBtn.click();

    await expect(page.getByRole("alert")).toBeVisible({ timeout: 10_000 });
    const after = await submitBtn.boundingBox();
    expect(after).not.toBeNull();
    expect(Math.abs(after!.y - before!.y)).toBeLessThanOrEqual(2);
  });

  test("protected APIs reject unauthenticated requests and /api/version responds", async ({ request }) => {
    const versionRes = await request.get("/api/version");
    expect(versionRes.status()).toBe(200);
    const versionJson = await versionRes.json();
    expect(typeof versionJson.version).toBe("string");
    expect(typeof versionJson.buildId).toBe("string");

    for (const path of [
      "/api/conversations",
      "/api/user/profile",
      "/api/conversations/nonexistent/messages",
    ]) {
      const res = await request.get(path);
      expect(res.status(), `GET ${path}`).toBe(401);
    }

    const passcodeRes = await request.post("/api/auth/passcode", {
      data: { action: "verify", passcode: "0000" },
    });
    expect(passcodeRes.status()).toBe(401);
  });
});

test.describe("Authenticated passcode & Android back smoke", () => {
  const email = process.env.E2E_EMAIL;
  const password = process.env.E2E_PASSWORD;
  const pin = process.env.E2E_PIN;

  test("unlocks passcode gate without keypad shift and handles Android back", async ({ page }) => {
    test.skip(!email || !password || !pin, "Set E2E_EMAIL, E2E_PASSWORD, and E2E_PIN to run authenticated smoke.");

    await page.goto("/login", { waitUntil: "networkidle" });
    await page.locator("#email").fill(email!);
    await page.locator("#password").fill(password!);
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.waitForURL(/\/chat/, { timeout: 20_000 });

    const key1 = page.getByRole("button", { name: "1", exact: true });
    if (await key1.isVisible({ timeout: 5_000 }).catch(() => false)) {
      const before = await key1.boundingBox();
      const wrongPin = pin!.startsWith("0") ? "9999" : "0000";
      for (const digit of wrongPin.split("")) {
        await page.getByRole("button", { name: digit, exact: true }).click();
      }
      await page.waitForTimeout(300);
      const after = await key1.boundingBox();
      if (before && after) {
        expect(Math.abs(after.y - before.y)).toBeLessThanOrEqual(2);
      }
      for (const digit of pin!.split("")) {
        await page.getByRole("button", { name: digit, exact: true }).click();
      }
    }

    await expect(page.getByRole("button", { name: /settings/i }).first()).toBeVisible({ timeout: 15_000 });
    const hasBackBridge = await page.evaluate(
      () => typeof (window as unknown as { __chatsphereHandleAndroidBack?: unknown }).__chatsphereHandleAndroidBack === "function"
    );
    expect(hasBackBridge).toBe(true);
  });
});
