import { test, expect as baseExpect } from "@playwright/test";
// Browser runs refresh every five seconds; leave room for a complete poll.
const expect = baseExpect.configure({ timeout: 10_000 });
const route = "/tests/theme/index.html?view=ai-agent&locale=en-US";

test("opens a long conversation at the bottom on the first rendered frame", async ({ page }) => {
  await page.goto(route);
  const prompt = page.getByRole("textbox", { name: "Prompt", exact: true });
  const title = "A long conversation";
  await prompt.fill([title, ...Array.from({ length: 45 }, (_, i) => `History line ${i + 1}`)].join("\n"));
  await prompt.press("Enter");
  const thread = page.locator('[aria-live="polite"]').filter({ has: page.locator(".ai-message-list") });
  await expect(thread.locator('[data-message-role="assistant"]')).toContainText("Answer 1");

  await page.getByRole("button", { name: "New conversation", exact: true }).click();
  await expect(thread.locator('[data-message-role="user"]')).toHaveCount(0);
  await page.evaluate(() => {
    const viewport = document.querySelector('[aria-live="polite"]:has(.ai-message-list)')!;
    const recordFirstFrame = () => {
      if (!viewport.querySelector('[data-message-role="user"]')) {
        requestAnimationFrame(recordFirstFrame);
        return;
      }
      const { scrollHeight, clientHeight, scrollTop } = viewport;
      viewport.setAttribute("data-first-frame-distance", String(scrollHeight - clientHeight - scrollTop));
    };
    requestAnimationFrame(recordFirstFrame);
  });
  await page.getByRole("button", { name: new RegExp(`^${title}`) }).click();
  await expect(thread).toHaveAttribute("data-first-frame-distance", /^[01]$/);
  expect(await thread.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeGreaterThan(100);
});

test("previews and downloads an image-only response after reopening its conversation", async ({ page }) => {
  await page.goto(route);
  const prompt = page.getByRole("textbox", { name: "Prompt", exact: true });
  await prompt.fill("Draw a mountain");
  await prompt.press("Enter");
  const image = page.getByRole("img", { name: "Mountain", exact: true });
  await expect(image).toHaveJSProperty("naturalWidth", 1);
  await page.getByRole("button", { name: "New conversation", exact: true }).click();
  await expect(image).toHaveCount(0);
  await page.getByRole("button", { name: /^Draw a mountain/ }).click();
  await expect(image).toHaveJSProperty("naturalWidth", 1);

  const preview = page.getByRole("button", { name: "Preview: Mountain", exact: true });
  await preview.click();
  const dialog = page.getByRole("dialog", { name: "Generated image preview" });
  await expect(dialog.getByRole("img")).toHaveJSProperty("naturalWidth", 1);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(preview).toBeFocused();

  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download image", exact: true }).click();
  expect((await download).suggestedFilename()).toBe("lanmind-image-fixture.png");
});

test("copies a generated image into the work item and Wiki when converting a reply", async ({ page }) => {
  const uploads: { path: string; data: string }[] = [];
  await page.route('**/api/wiki/assets/*', async (route) => {
    uploads.push({ path: new URL(route.request().url()).pathname, data: route.request().postDataBuffer()!.toString('base64') });
    await route.fulfill({ status: 204 });
  });
  await page.goto(route);
  const prompt = page.getByRole('textbox', { name: 'Prompt', exact: true });
  await prompt.fill('Draw a mountain');
  await prompt.press('Enter');
  await expect(page.getByRole('img', { name: 'Mountain', exact: true })).toHaveJSProperty('naturalWidth', 1);

  await page.getByRole('button', { name: 'Turn into a work item', exact: true }).click();
  const task = page.getByRole('dialog', { name: 'Create task', exact: true });
  await expect(task.getByText('lanmind-image-fixture.png', { exact: true })).toBeVisible();
  await task.getByRole('button', { name: 'Preview', exact: true }).click();
  await expect(task.getByRole('img', { name: 'Mountain', exact: true })).toHaveJSProperty('naturalWidth', 1);
  await task.getByRole('button', { name: 'Create task', exact: true }).click();
  await expect(task).toBeHidden();
  const savedTask = await page.evaluate(() => (window as any).__aiFixture.convertedTask);
  const attachment = savedTask.attachments[0];
  expect(savedTask.title).toBe('Mountain');
  expect(savedTask.description).toBe(`![Mountain](lanmind-attachment:${encodeURIComponent(attachment.id)})`);
  expect(attachment).toMatchObject({ name: 'lanmind-image-fixture.png', type: 'image/png', size: 68 });

  const wiki = page.getByRole('button', { name: 'Save to Wiki', exact: true });
  await page.evaluate(() => { (window as any).__aiFixture.failImageRead = true; });
  await wiki.click();
  await expect(page.getByText('Image not found', { exact: true })).toBeVisible();
  expect(uploads).toHaveLength(0);
  await page.evaluate(() => { (window as any).__aiFixture.failImageRead = false; });
  await wiki.click();
  await expect(page.getByRole('button', { name: 'Saved to Wiki', exact: true })).toBeVisible();
  const wikiPage = await page.evaluate(() => (window as any).__aiFixture.conversions.find((item: any) => item.type === 'wiki'));
  expect(uploads).toHaveLength(1);
  expect(wikiPage).toMatchObject({ title: 'Mountain', content: `![Mountain](${uploads[0].path.replace(/^\/api\/wiki\//, '')})` });
  expect(attachment.dataUrl).toBe(`data:image/png;base64,${uploads[0].data}`);
});

test("shows only reported token fields after a reply ends", async ({ page }) => {
  await page.goto(route);
  const prompt = page.getByRole("textbox", { name: "Prompt", exact: true });
  const reported = page.getByRole("group", { name: "Reported tokens" });
  await prompt.fill("no usage data");
  await prompt.press("Enter");
  await expect(page.getByText("Answer 1: code 42. no usage data")).toBeVisible();
  await expect(reported).toHaveCount(0);

  await prompt.fill("report token usage");
  await prompt.press("Enter");
  await expect(reported).toContainText("Input 1,234");
  await expect(reported).toContainText("Output 57");
  await expect(reported).toContainText("Cache read 0");
  await expect(reported).not.toContainText("Cache write");
  await expect(reported).not.toContainText("Total");
  const footer = reported.locator("xpath=ancestor::footer");
  const regenerate = footer.getByRole("button", { name: "Regenerate", exact: true });
  await expect(regenerate).toHaveText("");
  const buttonBox = (await regenerate.boundingBox())!;
  const usageBox = (await reported.boundingBox())!;
  expect(usageBox.x).toBeGreaterThan(buttonBox.x + buttonBox.width);
  expect(Math.abs(usageBox.y + usageBox.height / 2 - buttonBox.y - buttonBox.height / 2)).toBeLessThan(2);
});

test("shows icon-only reply conversions directly alongside the other actions", async ({ page }) => {
  await page.goto(route);
  const prompt = page.getByRole("textbox", { name: "Prompt", exact: true });
  await prompt.fill("Prepare a launch checklist");
  await prompt.press("Enter");
  const reply = page.locator('[data-message-role="assistant"]').filter({ hasText: "Answer 1" });
  const workItem = reply.getByRole("button", { name: "Turn into a work item" });
  const wiki = reply.getByRole("button", { name: "Save to Wiki" });
  await expect(reply.getByRole("button", { name: "More actions", exact: true })).toHaveCount(0);
  await expect(workItem).toBeVisible();
  await expect(workItem).toHaveText("");
  await expect(wiki).toBeVisible();
  await expect(wiki).toHaveText("");
  await workItem.press("Enter");
  await wiki.press("Enter");
  const conversions = await page.evaluate(() => (window as any).__aiFixture.conversions);
  expect(conversions.map((entry: { type: string; content: string }) => [entry.type, entry.content])).toEqual([
    ["task", "Answer 1: code 42. Prepare a launch checklist"],
    ["wiki", "Answer 1: code 42. Prepare a launch checklist"],
  ]);
});

test("keeps the draft and replaces an expired file Agent grant", async ({ page }) => {
  await page.goto(route);
  await page.evaluate(() => {
    (window as any).__TAURI_INTERNALS__ = {
      invoke: async (command: string) => {
        if (command === "plugin:dialog|open") return "C:/fixture/project";
        throw Error(`Unexpected command: ${command}`);
      },
    };
  });
  await page.getByRole("button", { name: "Chat", exact: true }).click();
  await page.getByRole("option", { name: "File Agent", exact: true }).click();
  const authorize = page.getByRole("button", { name: "Authorize local folder", exact: true });
  await authorize.click();
  const selectFolder = page.getByRole("button", { name: "Authorize Folder", exact: true });
  await selectFolder.click();
  await expect(authorize).toHaveText("1");
  await authorize.press("Escape");
  await expect(selectFolder).toHaveCount(0);
  const expiredId = await page.evaluate(() => {
    const roots = (window as any).__aiFixture.data.roots;
    return roots.pop().id;
  });

  const prompt = page.getByRole("textbox", { name: "Prompt", exact: true });
  await prompt.fill("Keep this file Agent draft");
  await prompt.press("Enter");
  await expect(page.getByText("The previous folder grant has expired.", { exact: false })).toBeVisible();
  await expect(prompt).toHaveValue("Keep this file Agent draft");
  const send = page.getByRole("button", { name: "Send", exact: true });
  await expect(send).toBeDisabled();
  await page.getByRole("button", { name: "Authorize folder again", exact: true }).click();
  await expect(send).toBeEnabled();
  await send.click();
  await expect(page.locator('[data-message-role="user"]')).toHaveText(/Keep this file Agent draft/);
  const used = await page.evaluate(() => (window as any).__aiFixture.requests.map((request: any) => request.rootIds));
  expect(used).toHaveLength(1);
  expect(used[0]).toHaveLength(1);
  expect(used[0][0]).not.toBe(expiredId);
});

test("expired tool tests keep drafts intact and allow sending in Chat", async ({ page }) => {
  await page.goto(route);
  const mode = page.getByRole("button", { name: "Chat", exact: true });
  const prompt = page.getByRole("textbox", { name: "Prompt", exact: true });
  await expect(mode).toBeVisible();
  await page.evaluate(() => {
    for (const connection of (window as any).__aiFixture.data.catalog.connections) connection.configRevision++;
  });
  await page.getByRole("button", { name: "Models and Agent settings" }).click();
  const settings = page.getByRole("dialog", { name: "Models and Agent settings" });
  await settings.getByRole("button", { name: "Close", exact: true }).click();
  await prompt.fill("Keep this draft");
  await mode.click();
  await page.getByRole("option", { name: "Workspace Agent", exact: true }).click();
  await expect(page.getByText("The selected model needs to pass the tool-calling test", { exact: false })).toBeVisible();
  const send = page.getByRole("button", { name: "Send", exact: true });
  await expect(send).toBeDisabled();
  await expect(prompt).toHaveValue("Keep this draft");
  await page.getByRole("button", { name: "Switch to Chat", exact: true }).click();
  await expect(prompt).toHaveValue("Keep this draft");
  await send.click();
  await expect(page.getByText("Answer 1: code 42.", { exact: false })).toBeVisible();
  expect(await page.evaluate(() => (window as any).__aiFixture.requests.map((request: any) => request.mode))).toEqual(["chat"]);
});

test("a tool test that expires before sending offers Chat without retrying the Agent request", async ({ page }) => {
  await page.goto(route);
  await page.getByRole("button", { name: "Chat", exact: true }).click();
  await page.getByRole("option", { name: "Workspace Agent", exact: true }).click();
  const prompt = page.getByRole("textbox", { name: "Prompt", exact: true });
  const send = page.getByRole("button", { name: "Send", exact: true });
  await prompt.fill("Keep this Agent draft");
  await expect(send).toBeEnabled();
  await page.evaluate(() => {
    for (const connection of (window as any).__aiFixture.data.catalog.connections) connection.configRevision++;
  });
  await send.click();
  await page.getByRole("button", { name: "Switch to Chat", exact: true }).click();
  await expect(prompt).toHaveValue("Keep this Agent draft");
  await send.click();
  await expect(page.getByText("Answer 1: code 42.", { exact: false })).toBeVisible();
  expect(await page.evaluate(() => (window as any).__aiFixture.requests.map((request: any) => request.mode))).toEqual(["chat"]);
});

test("groups duplicate model IDs, keeps two turns and preserves answer versions", async ({
  page,
}) => {
  await page.goto(route);
  const model = page.getByRole("button", { name: "Model", exact: true });
  await model.click();
  const menu = page.getByRole("listbox", { name: "Model", exact: true });
  await expect(menu.getByText("Llama", { exact: true })).toBeVisible();
  await expect(menu.getByText("GPU vLLM", { exact: true })).toBeVisible();
  await expect(menu.getByRole("option")).toHaveCount(2);
  await menu.getByRole("option").nth(1).click();
  const prompt = page.getByRole("textbox", { name: "Prompt", exact: true });
  await prompt.fill("Remember code 42");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(
    page.getByText("Answer 1: code 42.", { exact: false }),
  ).toBeVisible();
  await prompt.fill("What is my code?");
  await prompt.press("Enter");
  await expect(
    page.getByText("Answer 2: code 42.", { exact: false }),
  ).toBeVisible();
  const search = page.getByRole("textbox", { name: "Search conversations" });
  await search.fill("What is my code?");
  await expect(
    page.getByTitle("Open this conversation", { exact: true }),
  ).toHaveCount(1);
  await search.fill("missing search phrase");
  await expect(
    page.getByText("No matching conversations", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Clear search" }).click();
  await expect(page.locator('[data-message-role="user"]')).toHaveCount(2);
  await expect
    .poll(() =>
      page.evaluate(() =>
        (window as any).__aiFixture.requests
          .slice(0, 2)
          .map((r: any) => r.modelRef.connectionId),
      ),
    )
    .toEqual(["gpu", "gpu"]);
  await page
    .getByRole("button", { name: "Regenerate", exact: true })
    .last()
    .click();
  await expect(
    page.getByText("Answer 3: code 42.", { exact: false }),
  ).toBeVisible();
  await expect(page.locator('[data-message-role="user"]')).toHaveCount(2);
  const versions = page.getByRole("button", { name: "Answer versions" });
  await versions.click();
  await expect(page.getByRole("option")).toHaveCount(2);
  await page.getByRole("option").first().click();
  await expect(
    page.getByText("Answer 2: code 42.", { exact: false }),
  ).toBeVisible();
});
test("stops an active run and obtains one explicit approval for a write", async ({
  page,
}) => {
  await page.goto(route);
  const prompt = page.getByRole("textbox", { name: "Prompt", exact: true });
  await prompt.fill("wait for a long response");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  await expect(page.getByText("Stopped", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Chat", exact: true }).click();
  await page.getByRole("option", { name: "Workspace Agent", exact: true }).click();
  await prompt.fill("create task Review plan");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Approve operation" }),
  ).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => (window as any).__aiFixture.writes))
    .toBe(0);
  await page.getByRole("button", { name: "Approve operation" }).click();
  await expect(page.getByText("Task created.", { exact: true })).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => (window as any).__aiFixture.writes))
    .toBe(1);
  await page
    .getByRole("button", { name: "Regenerate", exact: true })
    .last()
    .click();
  await expect(
    page.getByText("Answer 3: code 42.", { exact: false }),
  ).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => (window as any).__aiFixture.writes))
    .toBe(1);
});
test("saves a preset connection and keeps credential values out of the read response", async ({
  page,
}) => {
  await page.goto(route);
  await page.getByRole("button", { name: "Models and Agent settings" }).click();
  const dialog = page.getByRole("dialog", { name: "Models and Agent settings" });
  await dialog.getByRole("button", { name: /SGLang/ }).click();
  const providerDialog = page.getByRole("dialog", { name: /New Model Provider|Edit Model Provider/ });
  await expect(providerDialog.getByRole("textbox", { name: "Base URL" })).toHaveValue(
    "http://127.0.0.1:30000/v1",
  );
  await providerDialog.getByRole("textbox", { name: "Name", exact: true }).fill("SGLang lab");
  await providerDialog.locator('input[type="password"]').fill("fixture-private-key");
  const modelInput = providerDialog.getByRole("textbox", { name: "Remote model ID", exact: true });
  await modelInput.fill("same-model");
  await modelInput.press("Enter");
  await providerDialog.locator('button').filter({ hasText: /(保存供应商|Save Provider)/ }).click();
  await expect(providerDialog).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => (window as any).__aiFixture.data.catalog.connections.length)).toBe(3);
  const providerCard = dialog.locator("div.group").filter({ hasText: "SGLang lab" });
  await providerCard.getByTitle("Edit provider", { exact: true }).click();
  await expect(providerDialog.locator('input[type="password"]')).toHaveValue("");
  await expect(providerDialog.locator('input[type="password"]')).toHaveAttribute(
    "placeholder",
    "Saved; leave blank to keep the current credential",
  );
  await expect
    .poll(() =>
      page.evaluate(() =>
        JSON.stringify((window as any).__aiFixture.data.catalog).includes(
          "fixture-private-key",
        ),
      ),
    )
    .toBe(false);
});
test("saves an Anthropic-compatible gateway and restores its provider type", async ({ page }) => {
  await page.goto(route);
  await page.getByRole("button", { name: "Models and Agent settings" }).click();
  const settings = page.getByRole("dialog", { name: "Models and Agent settings" });
  await settings.getByRole("button", { name: /Anthropic Compatible/ }).click();
  const provider = page.getByRole("dialog", { name: "New Model Provider" });
  await expect(provider.getByRole("textbox", { name: "Base URL", exact: true })).toHaveValue("https://api.anthropic.com/v1");
  await expect(provider.getByRole("button", { name: "Provider Type", exact: true })).toContainText("Anthropic Compatible");
  await provider.getByRole("textbox", { name: "Name", exact: true }).fill("Anthropic gateway");
  await provider.getByRole("textbox", { name: "Base URL", exact: true }).fill("http://gateway.invalid/v1");
  const model = provider.getByRole("textbox", { name: "Remote model ID", exact: true });
  await model.fill("claude-fixture");
  await model.press("Enter");
  await provider.getByRole("button", { name: "Save Provider", exact: true }).click();
  await expect(provider).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => {
    const connection = (window as any).__aiFixture.data.catalog.connections.find((c: any) => c.name === "Anthropic gateway");
    return { type: connection?.providerType, model: connection?.models[0]?.remoteModelId };
  })).toEqual({ type: "anthropic-compatible", model: "claude-fixture" });
  await settings.locator("div.group").filter({ hasText: "Anthropic gateway" }).getByTitle("Edit provider", { exact: true }).click();
  const edit = page.getByRole("dialog", { name: "Edit Model Provider" });
  await expect(edit.getByRole("button", { name: "Provider Type", exact: true })).toContainText("Anthropic Compatible");
  await expect(edit.getByRole("textbox", { name: "Base URL", exact: true })).toHaveValue("http://gateway.invalid/v1");
});

test("discovers and binds selected MCP tools and saves an app schedule", async ({
  page,
}) => {
  await page.goto(route);
  await page.getByRole("button", { name: "Models and Agent settings" }).click();
  const dialog = page.getByRole("dialog", { name: "Models and Agent settings" });
  await dialog.getByRole("button", { name: "MCP client", exact: true }).click();
  await dialog.getByRole("button", { name: "Add MCP connection" }).click();
  const mcpDialog = page.getByRole("dialog", { name: /Add MCP Server|Configure MCP Server/ });
  await mcpDialog.getByRole("button", { name: "Save", exact: true }).click();
  await dialog.getByRole("button", { name: "Edit", exact: true }).click();
  await mcpDialog.getByRole("button", { name: "Discover tools" }).click();
  await mcpDialog.getByRole("checkbox", { name: "echo", exact: true }).check();
  await mcpDialog
    .getByRole("checkbox", { name: "Grant read-only access", exact: false })
    .check();
  await mcpDialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as any).__aiFixture.data.extensions.find(
            (e: any) => e.kind === "mcp",
          ).config.enabledTools,
      ),
    )
    .toEqual(["echo"]);
  await dialog.getByRole("button", { name: "Schedules", exact: true }).click();
  await dialog.getByRole("button", { name: "Add schedule" }).click();
  const scheduleDialog = page.getByRole("dialog", { name: /New Scheduled Task|Edit Scheduled Task/ });
  await scheduleDialog
    .getByRole("textbox", { name: "Name", exact: true })
    .fill("Daily task review");
  await scheduleDialog
    .getByRole("textbox", { name: "Prompt", exact: true })
    .fill("Summarize my current tasks");
  await scheduleDialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    dialog.getByText("Daily task review", { exact: true }),
  ).toBeVisible();
  const historyBtn = dialog.getByRole("button", { name: /History|执行记录/ });
  await expect(historyBtn).toBeVisible();
  await historyBtn.click();
  const historyModal = page.getByRole("dialog", { name: /Execution History|定时任务执行记录/ });
  await expect(historyModal).toBeVisible();
  await historyModal.getByRole("button", { name: /Close|关闭/ }).click();
  await expect(historyModal).toBeHidden();
  await expect
    .poll(() =>
      page.evaluate(() => (window as any).__aiFixture.data.schedules.length),
    )
    .toBe(1);
  const mcpName = await page.evaluate(
    () =>
      (window as any).__aiFixture.data.extensions.find(
        (e: any) => e.kind === "mcp",
      ).name,
  );
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("button", { name: "Chat", exact: true }).click();
  await page.getByRole("option", { name: "Workspace Agent", exact: true }).click();
  await page.getByRole("button", { name: "MCP", exact: true }).click();
  await expect(
    page.getByRole("checkbox", { name: `${mcpName} MCP`, exact: true }),
  ).toBeVisible();
});
