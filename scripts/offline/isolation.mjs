import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, symlinkSync, copyFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { createServer } from "node:net";
import { setTimeout as wait } from "node:timers/promises";
import { chromium } from "playwright-core";

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH,
  args: ["--no-sandbox"],
});
try {
  for (const role of ["mainnet", undefined, "sandbox"]) {
    const dir = mkdtempSync(tmpdir() + "/crew-test-");
    const server = createServer().listen(0, "127.0.0.1");
    await once(server, "listening");
    const port = String(server.address().port);
    server.close();
    for (const file of [".next", "node_modules"])
      symlinkSync(process.cwd() + "/" + file, dir + "/" + file);
    for (const file of ["next.config.mjs", "package.json"])
      copyFileSync(file, dir + "/" + file);
    const child = spawn(
      process.execPath,
      ["node_modules/.bin/next", "start", "-H", "127.0.0.1", "-p", port],
      {
        cwd: dir,
        stdio: "inherit",
        env: {
          PATH: process.env.PATH,
          VERCEL: "1",
          VERCEL_ENV: "production",
          CREW_ENVIRONMENT: role,
          CREW_SANDBOX_ORIGIN: "https://sandbox.example.com",
          NEXT_TELEMETRY_DISABLED: "1",
        },
      },
    );
    try {
      const url = "http://127.0.0.1:" + port;
      const page = await browser.newPage();
      page.setDefaultTimeout(5000);
      for (let i = 0; i < 40; i++) {
        try {
          await fetch(url);
          break;
        } catch {
          await wait(150);
        }
      }
      for (const path of role === "sandbox"
        ? ["/mainnet"]
        : ["/", "/sandbox#pay/test/example", "/mainnet#create"]) {
        await page.goto(url + path);
        await page
          .getByRole("heading", { name: "Live Mainnet payments are locked." })
          .waitFor();
        assert.equal(
          await page.getByRole("link", { name: "Open Sandbox" }).getAttribute("href"),
          role === "sandbox"
            ? "/sandbox"
            : "https://sandbox.example.com/sandbox",
        );
      }
      if (role === "sandbox") {
        await page.goto(url + "/sandbox");
        await page.getByRole("link", { name: "Try demo" }).click();
        await page
          .getByRole("link", { name: "Try demo" })
          .waitFor({ state: "hidden" });
        await page.locator("button").first().waitFor({ state: "attached" });
      } else {
        for (const api of [
          "health",
          "cron",
          "quote",
          "setup",
          "readiness",
          "crew",
        ]) {
          const method = ["health", "cron", "quote"].includes(api)
            ? "GET"
            : "POST";
          const res = await fetch(url + "/api/" + api, { method });
          assert.equal(res.status, 503, api);
          assert.match((await res.json()).error, /disabled/);
        }
      }
      await page.close();
      console.log(role ?? "unconfigured", "isolation passed");
    } finally {
      if (child.exitCode === null) {
        const end = once(child, "exit");
        child.kill();
        await end;
      }
      rmSync(dir, { recursive: true, force: true });
    }
  }
} finally {
  await browser.close();
}
