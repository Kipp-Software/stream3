import { execSync } from "node:child_process";
import { readdir, readFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";

// Preserve upstream notices, including vendored licenses, without shipping
// the full dependency trees alongside the JavaScript bundles.
export async function dependencyNotices() {
  const licenses: Record<string, { paths: string[] }[]> = JSON.parse(
    execSync("pnpm licenses list --prod --json", { encoding: "utf8" }),
  );
  const notices: string[] = [];
  const directories = Object.values(licenses)
    .flat()
    .flatMap(({ paths }) => paths);
  for (const directory of directories) {
    const { name, version } = JSON.parse(
      await readFile(join(directory, "package.json"), "utf8"),
    );
    const files = await readdir(directory, {
      recursive: true,
      withFileTypes: true,
    });
    for (const file of files) {
      if (
        !file.isFile() ||
        !/^(licen[cs]e|copying|notice|third[_-]?party[_-]?notice)/i.test(
          file.name,
        )
      )
        continue;
      const path = join(file.parentPath, file.name);
      const source = relative(directory, path).split(sep).join("/");
      notices.push(
        `${name} ${version} — ${source}\n\n${await readFile(path, "utf8")}`,
      );
    }
  }
  return notices.sort().join("\n\n");
}
