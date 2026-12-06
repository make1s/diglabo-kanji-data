/** ローカルの配布候補を用意する。外部公開・タグ操作・ライセンス変更は行わない。 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { copyFileSync, cpSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../", import.meta.url));
const file = (path: string): string => resolve(root, path);
const readJson = (path: string): Record<string, unknown> => JSON.parse(readFileSync(file(path), "utf8")) as Record<string, unknown>;
const data = readJson("dist/index.json");
const font = readJson("dist/fonts/manifest.json");
assert.equal(data.version, font.version);
assert.equal(font.sha256, createHash("sha256").update(readFileSync(file("dist/fonts/tehon.woff2"))).digest("hex"));
const fontExt = readJson("dist/fonts/manifest-ext.json");
assert.equal(data.version, fontExt.version);
assert.equal(fontExt.sha256, createHash("sha256").update(readFileSync(file("dist/fonts/tehon-ext.woff2"))).digest("hex"));
const renderer = readJson("packages/kanji/package.json");
const dataPkg = readJson("packages/data/package.json");
// 同梱 README の unicode-range（U+4E00-9FFF）が tehon-ext.woff2 の字をすべて覆うことを確かめる。
for (const c of data.chars as { codepoint: string; jisLevel?: number }[]) {
  if (c.jisLevel !== undefined) assert.ok(Number.parseInt(c.codepoint, 16) >= 0x4e00 && Number.parseInt(c.codepoint, 16) <= 0x9fff, `unicode-range の外の字: ${c.codepoint}`);
}
const count = (n: unknown): string => Number(n).toLocaleString("en-US");
const fontReadme = (): string => `# DiglaboTehon

WOFF2はWeb用、OTFはPCでの利用用です。CC BY-SA 4.0。再配布にはLICENSE・ATTRIBUTION.mdを同梱し、利用する画面や印刷物で出典を示してください。

- \`fonts/tehon.woff2\`・\`fonts/tehon.otf\`: 常用漢字・ひらがな・カタカナ・長音符と、教材の文に出る常用外の${(font.extraChars as unknown[]).length}字。計${count(font.glyphCount)}字。
- \`fonts/tehon-ext.woff2\`: JIS第1・第2水準のうち常用漢字の外の字。${count(fontExt.glyphCount)}字。Web用のWOFF2だけで、OTFはありません。

## Webで使う

二つのWOFF2を同じfamily名で読み、\`tehon-ext.woff2\`にだけ\`unicode-range\`を付けます。同じfamily名の@font-faceは後に書いたものから先に使われるので、\`tehon-ext.woff2\`を先に書きます。ブラウザは\`tehon.woff2\`に無い漢字が出たときだけ\`tehon-ext.woff2\`を読み込むので、常用漢字だけのページでは${(Number(fontExt.bytes) / 1e6).toFixed(1)}MBの追加の読み込みは起きません。

\`\`\`css
@font-face { font-family: DiglaboTehon; src: url("./fonts/tehon-ext.woff2") format("woff2"); unicode-range: U+4E00-9FFF; font-display: swap; }
@font-face { font-family: DiglaboTehon; src: url("./fonts/tehon.woff2") format("woff2"); font-display: swap; }
.tehon { font-family: DiglaboTehon, serif; }
\`\`\`

常用漢字だけを使う場合は、二つ目の@font-faceだけで足ります。英数字・句読点などはどちらのフォントにも無いので、併用するフォントで表示してください。
`;
const stage = file("artifacts/release-staging");
const out = file("artifacts");
mkdirSync(out, { recursive: true });
rmSync(stage, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });
const archives: string[] = [];
try {
  for (const kind of ["fonts", "data"]) {
    const dir = resolve(stage, kind);
    mkdirSync(dir, { recursive: true });
    for (const name of ["LICENSE", "ATTRIBUTION.md"]) copyFileSync(file(name), resolve(dir, name));
    if (kind === "fonts") {
      cpSync(file("dist/fonts"), resolve(dir, "fonts"), { recursive: true });
      writeFileSync(resolve(dir, "README.md"), fontReadme());
    } else {
      cpSync(file("dist/chars"), resolve(dir, "chars"), { recursive: true });
      copyFileSync(file("dist/index.json"), resolve(dir, "index.json"));
      copyFileSync(file("packages/data/dist/manifest.json"), resolve(dir, "manifest.json"));
      writeFileSync(resolve(dir, "README.md"), '# 文字別JSON\n\n必要な文字のchars/{codepoint}.jsonとmanifest.jsonをサイトへ同梱します。描画には{ record, manifest }を渡してください。index.jsonは任意の索引です。CC BY-SA 4.0。LICENSEとATTRIBUTION.mdも同梱してください。\n');
    }
    const paths: string[] = [];
    const visit = (current: string, prefix = ""): void => {
      for (const name of readdirSync(current).sort()) {
        const path = resolve(current, name);
        const rel = prefix + name;
        if (statSync(path).isDirectory()) visit(path, `${rel}/`);
        else { utimesSync(path, new Date("2000-01-01T00:00:00Z"), new Date("2000-01-01T00:00:00Z")); paths.push(rel); }
      }
    };
    visit(dir);
    const name = `diglabo-kanji-${kind}-${String(data.version)}.zip`;
    rmSync(resolve(out, name), { force: true });
    execFileSync("zip", ["-X", "-q", resolve(out, name), "-@"], { cwd: dir, input: paths.join("\n") + "\n", env: { ...process.env, TZ: "UTC" } });
    archives.push(name);
  }
} finally { rmSync(stage, { recursive: true, force: true }); }
const tarballs = [`diglabo-kanji-${String(renderer.version)}.tgz`, `diglabo-kanji-data-${String(dataPkg.version)}.tgz`];
const files = [...tarballs, ...archives].map((name) => {
  const bytes = readFileSync(resolve(out, name));
  return { file: name, bytes: bytes.byteLength, sha256: createHash("sha256").update(bytes).digest("hex") };
});
const manifest = {
  status: "local-candidate", readyForPublication: false,
  sourceCommit: execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(),
  sourceDirty: execFileSync("git", ["status", "--porcelain"], { cwd: root, encoding: "utf8" }).trim().length > 0,
  rendererVersion: renderer.version, dataPackageVersion: dataPkg.version, datasetVersion: data.version, schemaVersion: 1,
  currentRendererLicense: renderer.license,
  publicationChecks: ["npm公開時の本人認証と公開後の読み戻し", "デモの公開と表示確認"],
  files,
};
writeFileSync(resolve(out, "release-manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
writeFileSync(resolve(out, "SHA256SUMS"), files.map((f) => `${f.sha256}  ${f.file}`).join("\n") + "\n");
console.log(`配布候補を生成: ${files.length}ファイル / artifacts/release-manifest.json（外部公開前の確認事項あり）`);
