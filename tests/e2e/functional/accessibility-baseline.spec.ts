import { expect, test } from "@playwright/test";

test("login dialog traps keyboard focus and restores it on close", async ({ page }) => {
  await page.goto("/login");
  const trigger = page.locator(".showcase-hero-enter");
  await trigger.focus();
  await trigger.press("Enter");

  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.locator("input[name='email']")).toBeFocused();

  const lastFocusable = dialog.getByRole("button", { name: /立即注册/ });
  await lastFocusable.focus();
  await page.keyboard.press("Tab");
  await expect(dialog.getByRole("button", { name: /返回产品介绍/ })).toBeFocused();

  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
});

