import { readdir, readFile, rm, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outputDirectory = path.join(projectRoot, "dist", "server");
const sourcePaths = [
  "index.html",
  "data.json",
  "css",
  "assets/images",
  "fonts/HankenGrotesk-VariableFont_wght.ttf",
];

const contentTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ttf": "font/ttf",
};

async function collectFiles(sourcePath) {
  const absolutePath = path.join(projectRoot, sourcePath);
  const entries = await readdir(absolutePath, { withFileTypes: true }).catch(() => null);

  if (!entries) {
    return [absolutePath];
  }

  const nestedFiles = await Promise.all(
    entries.map((entry) =>
      collectFiles(path.join(sourcePath, entry.name)),
    ),
  );

  return nestedFiles.flat();
}

const absoluteFiles = (await Promise.all(sourcePaths.map(collectFiles))).flat();
const files = {};

for (const absoluteFile of absoluteFiles) {
  const relativePath = path.relative(projectRoot, absoluteFile).replaceAll("\\", "/");
  const extension = path.extname(relativePath);
  const contents = await readFile(absoluteFile);

  files[`/${relativePath}`] = {
    body: contents.toString("base64"),
    contentType: contentTypes[extension] ?? "application/octet-stream",
  };
}

const workerSource = `const FILES = ${JSON.stringify(files)};

function decodeBase64(value) {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);

  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }

  return bytes;
}

export default {
  fetch(request) {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method not allowed", {
        status: 405,
        headers: { Allow: "GET, HEAD" },
      });
    }

    const url = new URL(request.url);
    const pathname = url.pathname === "/" ? "/index.html" : url.pathname;
    const file = FILES[pathname];

    if (!file) {
      return new Response("Not found", { status: 404 });
    }

    const headers = new Headers({
      "Content-Type": file.contentType,
      "X-Content-Type-Options": "nosniff",
    });

    if (pathname.endsWith(".ttf") || pathname.includes("/assets/")) {
      headers.set("Cache-Control", "public, max-age=31536000, immutable");
    } else {
      headers.set("Cache-Control", "public, max-age=0, must-revalidate");
    }

    return new Response(
      request.method === "HEAD" ? null : decodeBase64(file.body),
      { headers },
    );
  },
};
`;

await rm(path.join(projectRoot, "dist"), { recursive: true, force: true });
await mkdir(outputDirectory, { recursive: true });
await writeFile(path.join(outputDirectory, "index.js"), workerSource);

console.log(`Built ${Object.keys(files).length} files for deployment.`);
