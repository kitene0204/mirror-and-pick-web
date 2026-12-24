// 폰(adb) 다루기 — 브라우저(WebUSB)와 시험(node) 양쪽에서 같이 쓰는 부분
import { AdbScrcpyClient, AdbScrcpyOptionsLatest } from "@yume-chan/adb-scrcpy";
import { ReadableStream } from "@yume-chan/stream-extra";

export const SCRCPY_VERSION = "5.1";
const SERVER_PATH = "/data/local/tmp/scrcpy-server.jar";
export const PHOTO_DIRS = ["/sdcard/DCIM/Camera", "/sdcard/DCIM/Screenshots"];
const IMG = /\.(jpe?g|png|webp|gif|bmp|heic|dng)$/i;

export async function startMirror(adb, serverBytes) {
  await AdbScrcpyClient.pushServer(adb, new ReadableStream({
    start(c) { c.enqueue(serverBytes); c.close(); },
  }), SERVER_PATH);
  const options = new AdbScrcpyOptionsLatest(
    { audio: false, control: true, maxSize: 1600, videoBitRate: 8_000_000, clipboardAutosync: true },
    { version: SCRCPY_VERSION },
  );
  return AdbScrcpyClient.start(adb, SERVER_PATH, options);
}

export async function listPhotos(adb) {
  const all = [];
  for (const dir of PHOTO_DIRS) {
    let entries;
    try { entries = await adb.sync.readdir(dir); } catch { continue; }
    for (const e of entries) {
      if (e.name.startsWith(".") || !IMG.test(e.name)) continue;
      all.push({ dir, name: e.name, path: `${dir}/${e.name}`, size: Number(e.size), mtime: Number(e.mtime) });
    }
  }
  return all.sort((a, b) => b.mtime - a.mtime);
}

export async function readFile(adb, path) {
  const parts = [];
  for await (const chunk of adb.sync.read(path)) parts.push(chunk.slice());
  return new Blob(parts);
}

export async function shell(adb, command) {
  const p = await adb.subprocess.noneProtocol.spawn(command);
  const parts = [];
  for await (const chunk of p.output) parts.push(chunk.slice());
  return new Blob(parts).text();
}

// 컴퓨터 파일을 폰에 넣는다. 그림·영상은 갤러리, 나머지는 다운로드의 MirrorPick 폴더. 있는 파일은 덮어쓰지 않는다.
const MEDIA = /\.(jpe?g|png|webp|gif|bmp|heic|mp4|mov|webm|mkv)$/i;
const quote = (s) => `'${s.replace(/'/g, `'\\''`)}'`;

export async function sendFile(adb, name, readable) {
  const dir = MEDIA.test(name) ? "/sdcard/Pictures/MirrorPick" : "/sdcard/Download/MirrorPick";
  const safe = name.replace(/[\\/:*?"<>|\x00-\x1f]/g, "_").replace(/^\.+/, "") || "file";
  const dot = safe.lastIndexOf(".");
  const stem = (dot > 0 ? safe.slice(0, dot) : safe).slice(0, 60), ext = dot > 0 ? safe.slice(dot) : "";
  await shell(adb, `mkdir -p ${dir}`);
  let path = `${dir}/${stem}${ext}`;
  for (let n = 2; (await shell(adb, `[ -e ${quote(path)} ] && echo Y`)).trim() === "Y"; n++) path = `${dir}/${stem} (${n})${ext}`;
  try {
    await adb.sync.write({ path, readable });
  } catch (e) {
    await shell(adb, `rm -f ${quote(path)}`).catch(() => {});
    throw e;
  }
  const uri = "file://" + path.split("/").map(encodeURIComponent).join("/");
  await shell(adb, `am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d ${quote(uri)}`);
  return path;
}

// 화면에서 '전송' 버튼 위치 찾기 (윈도우판 picker.py 의 tap_send_button 과 같은 기준)
export function findSendButton(nodes) {
  const words = ["전송", "보내기", "send", "보내"];
  const skip = ["미디어", "키보드 열기", "media", "attach", "첨부"];
  let best = null, bestScore = null;
  for (const n of nodes) {
    const label = `${n["content-desc"] || ""} ${n.text || ""} ${n["resource-id"] || ""}`.toLowerCase();
    if (n.enabled !== "true" || !words.some((w) => label.includes(w))) continue;
    if ((n.class || "").endsWith("EditText") || skip.some((w) => label.includes(w))) continue;
    const b = (n.bounds || "").match(/\d+/g);
    if (!b || b.length !== 4) continue;
    const [x1, y1, x2, y2] = b.map(Number);
    if (x2 <= x1 || y2 <= y1) continue;
    const exact = ["전송", "보내기", "send"].includes((n["content-desc"] || n.text || "").trim().toLowerCase());
    const score = [+exact, +(n.clickable === "true"), x2, y1];
    const better = !bestScore || score.some((v, i) => v > bestScore[i] && score.slice(0, i).every((u, j) => u === bestScore[j]));
    if (better) { best = { x: (x1 + x2) >> 1, y: (y1 + y2) >> 1 }; bestScore = score; }
  }
  return best;
}

export function parseNodes(xml) {
  return [...xml.matchAll(/<node\b([^>]*)>/g)].map((m) =>
    Object.fromEntries([...m[1].matchAll(/([\w-]+)="([^"]*)"/g)].map((a) => [a[1], a[2]])));
}

export async function tapSend(adb) {
  const out = await shell(adb, "uiautomator dump /dev/tty");
  const spot = findSendButton(parseNodes(out));
  if (spot) await shell(adb, `input tap ${spot.x} ${spot.y}`);
  return !!spot;
}
