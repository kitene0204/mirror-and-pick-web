// 시험: 이 PC의 adb 를 거쳐 실제 폰으로 core.js 를 돌려 본다 (읽기만, 터치·입력 없음)
import { readFileSync } from "node:fs";
import { build } from "esbuild";
import { AdbServerClient } from "@yume-chan/adb";
import { AdbServerNodeJsTcpConnector } from "@yume-chan/adb-server-node-tcp";

await build({ entryPoints: ["../src/core.js"], bundle: true, format: "esm", platform: "node", outfile: "core.test.mjs", nodePaths: ["node_modules"], logLevel: "warning" });
const core = await import("./core.test.mjs");
const client = new AdbServerClient(new AdbServerNodeJsTcpConnector());
const adb = await client.createAdb({ serial: process.argv[2] });

const photos = await core.listPhotos(adb);
console.log("photos", photos.length);
if (photos[0]) console.log("first read bytes", (await core.readFile(adb, photos[0].path)).size, "expected", photos[0].size);
console.log("ui nodes", core.parseNodes(await core.shell(adb, "uiautomator dump /dev/tty")).length);

const m = await core.startMirror(adb, new Uint8Array(readFileSync("../vendor/scrcpy-server.bin")));
m.output.pipeTo(new WritableStream({ write: (l) => console.log("[scrcpy]", l) })).catch(() => {});
const video = await m.videoStream;
console.log("codec", video.metadata.codec);
const reader = video.stream.getReader();
for (let i = 0; i < 2; i++) {
  const { value } = await reader.read();
  console.log("packet", value.type, value.data?.length ?? `${value.width}x${value.height}`);
}
console.log("controller", !!m.controller);
await m.close();
process.exit(0);
