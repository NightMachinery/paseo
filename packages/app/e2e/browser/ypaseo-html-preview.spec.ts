// YPaseo fork: see YPASEO.md. A previewed HTML file cannot take its own frame to a server.
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { expect, test } from "../support/fixtures";
import { openFileExplorer, openFileFromExplorer } from "../support/helpers/file-explorer";

const LEAVE = {
  script: (url: string) => `<script>setTimeout(() => location.replace("${url}"), 300)</script>`,
  refresh: (url: string) => `<meta http-equiv="refresh" content="0;url=${url}">`,
};

for (const [name, leave] of Object.entries(LEAVE)) {
  test(`a previewed page does not leave by ${name}`, async ({ page, withWorkspace }) => {
    const asked: string[] = [];
    const server = createServer((request, response) => {
      asked.push(request.url ?? "");
      response.end("gone");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;
    try {
      const workspace = await withWorkspace({ prefix: "html-preview-" });
      await writeFile(
        path.join(workspace.repoPath, "page.html"),
        `<p>Here</p>${leave(`http://127.0.0.1:${port}/${name}?d=secret`)}`,
      );
      await workspace.navigateTo();
      await openFileExplorer(page);
      await openFileFromExplorer(page, "page.html");
      await expect(page.getByTestId("file-html-preview")).toBeVisible({ timeout: 30_000 });
      // The rule can leave the frame blank, so only the server can tell what happened.
      await page.waitForTimeout(2000);
      expect(asked).toEqual([]);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
}
