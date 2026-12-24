import { Adb, adbDaemonAuthenticate } from "@yume-chan/adb";
import { AdbDaemonWebUsbDeviceManager } from "@yume-chan/adb-daemon-webusb";
import { AdbWebCryptoCredentialManager, TangoIndexedDbStorage } from "@yume-chan/adb-credential-web";
import { AndroidKeyCode, AndroidKeyEventAction, AndroidMotionEventAction, ScrcpyPointerId } from "@yume-chan/scrcpy";
import { AutoCanvasRenderer, WebCodecsVideoDecoder } from "@yume-chan/scrcpy-decoder-webcodecs";
import { startMirror, listPhotos, readFile, tapSend } from "./core.js";

const $ = (id) => document.getElementById(id);
const manager = AdbDaemonWebUsbDeviceManager.BROWSER;
const credentials = new AdbWebCryptoCredentialManager(new TangoIndexedDbStorage(), "mirror-and-pick-web");

let adb = null, client = null, decoder = null;

function status(text) { $("status").textContent = text; }

function showView(name) {
  for (const v of ["home", "mirror", "photos"]) $("view-" + v).hidden = v !== name;
  for (const b of document.querySelectorAll("[data-view]")) b.classList.toggle("on", b.dataset.view === name);
}

// ---------- 연결 ----------
async function connect(device) {
  status("폰에 연결하는 중… 폰에 'USB 디버깅 허용' 창이 뜨면 [허용]을 눌러 주세요.");
  let connection;
  try {
    connection = await device.connect();
  } catch (e) {
    console.error(e);
    status("폰을 다른 프로그램이 쓰고 있어요. 다른 크롬 탭이나 adb·scrcpy 프로그램을 끄고 다시 눌러 주세요.");
    return;
  }
  try {
    const transport = await adbDaemonAuthenticate({ serial: device.serial, connection, credentialManager: credentials });
    adb = new Adb(transport);
    transport.disconnected.then(disconnected, disconnected);
  } catch (e) {
    console.error(e);
    status("연결하지 못했어요. 케이블을 다시 꽂고, 폰에서 [허용]을 눌러 주세요.");
    return;
  }
  document.body.classList.add("connected");
  status(`연결됨: ${device.name || device.serial}`);
  showView("mirror");
  await mirror();
}

function disconnected() {
  adb = client = null;
  decoder?.dispose(); decoder = null;
  showCopied("");
  photos = []; selected.clear(); thumbs.clear(); $("grid").replaceChildren();
  document.body.classList.remove("connected");
  showView("home");
  status("연결이 끊겼어요. 케이블을 확인하고 다시 연결해 주세요.");
}

$("connect").onclick = async () => {
  try {
    const device = await manager.requestDevice();
    if (device) await connect(device);
  } catch (e) { console.error(e); status("연결 창을 열지 못했어요: " + e.message); }
};

// ---------- 화면 미러링 ----------
let videoW = 0, videoH = 0;

async function mirror() {
  if (!adb || client) return;
  try {
    const server = new Uint8Array(await (await fetch("vendor/scrcpy-server.bin")).arrayBuffer());
    client = await startMirror(adb, server);
    const video = await client.videoStream;
    const renderer = new AutoCanvasRenderer({ createCanvas: () => document.createElement("canvas") });
    const place = () => $("screen").replaceChildren(renderer.canvas);
    renderer.onTypeChanged(place);
    place();
    client.clipboard?.pipeTo(new WritableStream({ write: fromPhone })).catch((e) => console.error(e));
    decoder = new WebCodecsVideoDecoder({ codec: video.metadata.codec, renderer });
    decoder.sizeChanged(({ width, height }) => { videoW = width; videoH = height; });
    video.stream.pipeTo(decoder.writable).catch((e) => console.error(e));
    client.output.pipeTo(new WritableStream({ write: (line) => console.log("[scrcpy]", line) })).catch(() => {});
    const mine = client;
    mine.exited.then(() => {
      if (client !== mine) return;
      client = null; decoder?.dispose(); decoder = null;
      $("screen").replaceChildren();
      status("화면 보기가 멈췄어요. [다시 보기]를 눌러 주세요.");
    });
  } catch (e) {
    console.error(e, e.output);
    client = null;
    status("화면을 띄우지 못했어요: " + e.message);
  }
}
$("restart").onclick = async () => { const old = client; client = null; await old?.close(); decoder?.dispose(); decoder = null; await mirror(); };

function touch(action, e) {
  const canvas = $("screen").firstElementChild;
  if (!client?.controller || !canvas || !videoW) return;
  const r = canvas.getBoundingClientRect();
  const clamp = (v, max) => Math.max(0, Math.min(max - 1, Math.round(v)));
  client.controller.injectTouch({
    action,
    pointerId: e.pointerType === "mouse" ? ScrcpyPointerId.Finger : BigInt(e.pointerId),
    pointerX: clamp(((e.clientX - r.left) / r.width) * videoW, videoW),
    pointerY: clamp(((e.clientY - r.top) / r.height) * videoH, videoH),
    videoWidth: videoW,
    videoHeight: videoH,
    pressure: action === AndroidMotionEventAction.Up ? 0 : 1,
    actionButton: 0,
    buttons: 0,
  });
}
const screen = $("screen");
screen.addEventListener("pointerdown", (e) => {
  e.preventDefault();
  $("keys").focus({ preventScroll: true });
  if (e.button === 2) return key(AndroidKeyCode.AndroidBack);
  screen.setPointerCapture(e.pointerId);
  touch(AndroidMotionEventAction.Down, e);
});
screen.addEventListener("pointermove", (e) => { if (screen.hasPointerCapture(e.pointerId)) touch(AndroidMotionEventAction.Move, e); });
for (const type of ["pointerup", "pointercancel"]) {
  screen.addEventListener(type, (e) => { if (screen.hasPointerCapture(e.pointerId)) touch(AndroidMotionEventAction.Up, e); });
}
screen.addEventListener("contextmenu", (e) => e.preventDefault());
screen.addEventListener("wheel", (e) => {
  e.preventDefault();
  const canvas = screen.firstElementChild;
  if (!client?.controller || !canvas || !videoW) return;
  const r = canvas.getBoundingClientRect();
  client.controller.injectScroll({
    pointerX: Math.round(((e.clientX - r.left) / r.width) * videoW),
    pointerY: Math.round(((e.clientY - r.top) / r.height) * videoH),
    videoWidth: videoW, videoHeight: videoH,
    scrollX: -Math.sign(e.deltaX), scrollY: -Math.sign(e.deltaY), buttons: 0,
  });
}, { passive: false });

// ---------- 폰에서 복사한 글 ----------
let copied = "";
// 브라우저가 자동 복사를 막으면 [복사] 단추로 넣는다
async function toClipboard() {
  try {
    await navigator.clipboard.writeText(copied);
    status("폰에서 복사한 글을 이 컴퓨터에도 넣었어요. Ctrl+V로 붙여 넣으세요.");
  } catch (e) {
    console.error(e);
    status("폰에서 복사한 글이 왔어요. 옆의 [복사]를 눌러 주세요.");
  }
}
function showCopied(text) {
  copied = text;
  $("copied-text").textContent = text;
  $("copied").hidden = !text;
}
async function fromPhone(text) {
  if (!text) return;
  showCopied(text);
  await toClipboard();
}
$("copy").onclick = toClipboard;

// ---------- 글자·키 ----------
async function key(keyCode) {
  if (!client?.controller) return;
  for (const action of [AndroidKeyEventAction.Down, AndroidKeyEventAction.Up]) {
    await client.controller.injectKeyCode({ action, keyCode, repeat: 0, metaState: 0 });
  }
}
async function typeText(text) {
  if (!client?.controller || !text) return;
  if (/^[\x20-\x7e]+$/.test(text)) await client.controller.injectText(text);
  else await client.controller.setClipboard({ sequence: 0n, paste: true, content: text });
}
$("back").onclick = () => key(AndroidKeyCode.AndroidBack);
$("home").onclick = () => key(AndroidKeyCode.AndroidHome);
$("recent").onclick = () => key(AndroidKeyCode.AndroidAppSwitch);

// 폰 화면을 누른 뒤 바로 치는 타자: 보이지 않는 칸에서 한글 조합이 끝난 글자를 폰에 붙여 넣는다
const keys = $("keys");
const SPECIAL = { Enter: "Enter", Backspace: "Backspace", Delete: "Delete", ArrowLeft: "ArrowLeft", ArrowRight: "ArrowRight", ArrowUp: "ArrowUp", ArrowDown: "ArrowDown", Tab: "Tab", Escape: "AndroidBack" };
let queue = Promise.resolve();
const later = (job) => { queue = queue.then(job).catch((e) => console.error(e)); };
function flush() { const text = keys.value; keys.value = ""; if (text) later(() => typeText(text)); }
keys.addEventListener("input", (e) => { if (!e.isComposing) flush(); });
keys.addEventListener("compositionend", () => setTimeout(flush, 0));
keys.addEventListener("keydown", (e) => {
  if (e.isComposing || !(e.key in SPECIAL) || e.ctrlKey || e.metaKey) return;
  e.preventDefault();
  flush();
  later(() => key(AndroidKeyCode[SPECIAL[e.key]]));
});
keys.addEventListener("focus", () => screen.classList.add("typing"));
keys.addEventListener("blur", () => screen.classList.remove("typing"));

async function send(andSend) {
  const box = $("message"), text = box.value;
  if (!text.trim()) return;
  if (!client?.controller) return status("화면 보기가 켜져 있어야 보낼 수 있어요.");
  box.value = "";
  await client.controller.setClipboard({ sequence: 0n, paste: true, content: text });
  if (!andSend) return status("폰 입력칸에 붙여 넣었어요.");
  status("전송 버튼을 찾는 중…");
  await new Promise((r) => setTimeout(r, 500));
  if (await tapSend(adb)) status("보냈어요.");
  else { await key(AndroidKeyCode.Enter); status("전송 버튼을 못 찾아 Enter를 눌렀어요. 폰 화면을 확인해 주세요."); }
}
$("paste").onclick = () => send(false);
$("sendnow").onclick = () => send(true);
$("message").addEventListener("keydown", (e) => {
  if (e.key !== "Enter" || e.shiftKey || e.isComposing) return;
  e.preventDefault();
  send(e.ctrlKey || e.metaKey);
});

// ---------- 사진 ----------
let photos = [], folder = "", limit = 120, anchor = 0;
const selected = new Set();
const thumbs = new Map();
let loading = false;

async function loadPhotos() {
  if (!adb || loading) return;
  loading = true;
  status("사진 목록을 읽는 중…");
  try { photos = await listPhotos(adb); status(`사진 ${photos.length}장`); }
  catch (e) { console.error(e); status("사진을 읽지 못했어요: " + e.message); }
  loading = false;
  selected.clear();
  draw();
}
const shown = () => photos.filter((p) => !folder || p.dir.endsWith(folder));

// 미리보기는 한 장씩 차례로 읽는다 (폰과 케이블이 한 줄이라)
const waiting = [];
let working = false;
async function work() {
  if (working) return;
  working = true;
  while (waiting.length && adb) {
    const { img, p } = waiting.shift();
    if (!img.isConnected) continue;
    try {
      if (!thumbs.has(p.path)) {
        const bitmap = await createImageBitmap(await readFile(adb, p.path), { resizeWidth: 300, resizeQuality: "medium" });
        const c = new OffscreenCanvas(bitmap.width, bitmap.height);
        c.getContext("2d").drawImage(bitmap, 0, 0);
        bitmap.close();
        thumbs.set(p.path, URL.createObjectURL(await c.convertToBlob({ type: "image/jpeg", quality: 0.8 })));
      }
      img.src = thumbs.get(p.path);
    } catch { img.closest("figure").classList.add("noimg"); }
  }
  working = false;
}
const seen = new IntersectionObserver((entries) => {
  for (const en of entries) {
    if (!en.isIntersecting) continue;
    seen.unobserve(en.target);
    waiting.push({ img: en.target, p: en.target.photo });
  }
  work();
}, { rootMargin: "200px" });

function draw() {
  seen.disconnect();
  waiting.length = 0;
  const list = shown();
  $("grid").replaceChildren(...list.slice(0, limit).map((p, i) => {
    const fig = document.createElement("figure"), img = new Image(), cap = document.createElement("figcaption");
    cap.textContent = p.name; img.alt = p.name; img.draggable = false; img.photo = p;
    fig.tabIndex = 0;
    fig.append(img, cap);
    fig.classList.toggle("sel", selected.has(p.path));
    fig.onclick = (e) => pick(i, e.shiftKey);
    fig.onkeydown = (e) => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); pick(i, e.shiftKey); } };
    fig.ondblclick = () => view(p);
    if (thumbs.has(p.path)) img.src = thumbs.get(p.path); else seen.observe(img);
    return fig;
  }));
  $("more").hidden = list.length <= limit;
  count();
}
function pick(i, range) {
  const list = shown();
  if (range) for (let k = Math.min(i, anchor); k <= Math.max(i, anchor); k++) selected.add(list[k].path);
  else { const path = list[i].path; selected.has(path) ? selected.delete(path) : selected.add(path); anchor = i; }
  mark();
}
function mark() {
  [...$("grid").children].forEach((f) => f.classList.toggle("sel", selected.has(f.firstElementChild.photo.path)));
  count();
}
function count() {
  $("save").disabled = !selected.size;
  $("save").textContent = selected.size ? `${selected.size}장 저장하기` : "저장하기";
}
async function view(p) {
  const url = URL.createObjectURL(await readFile(adb, p.path));
  $("big").src = url;
  $("viewer").showModal();
  $("viewer").onclose = () => URL.revokeObjectURL(url);
}

async function freeName(dir, name) {
  const dot = name.lastIndexOf("."), stem = name.slice(0, dot), ext = name.slice(dot);
  for (let n = 1, next = name; ; next = `${stem} (${++n})${ext}`) {
    try { await dir.getFileHandle(next); } catch (e) { if (e.name === "NotFoundError") return next; throw e; }
  }
}
$("save").onclick = async () => {
  const list = photos.filter((p) => selected.has(p.path));
  let dir = null;
  if (window.showDirectoryPicker) {
    try { dir = await showDirectoryPicker({ mode: "readwrite" }); }
    catch (e) { if (e.name === "AbortError") return; }
  }
  $("save").disabled = true;
  let done = 0;
  try {
    for (const p of list) {
      status(`저장하는 중… ${done + 1}/${list.length}`);
      const blob = await readFile(adb, p.path);
      if (dir) {
        const out = await (await dir.getFileHandle(await freeName(dir, p.name), { create: true })).createWritable();
        await out.write(blob);
        await out.close();
      } else {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob); a.download = p.name; a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      }
      done++;
    }
    status(`${done}장 저장했어요. 폰의 원본은 그대로예요.`);
    selected.clear(); mark();
  } catch (e) { console.error(e); status(`${done}장 저장한 뒤 멈췄어요: ${e.message}`); count(); }
};

$("reload").onclick = () => { thumbs.clear(); loadPhotos(); };
$("more").onclick = () => { limit += 120; draw(); };
$("all").onclick = () => { shown().forEach((p) => selected.add(p.path)); mark(); };
$("none").onclick = () => { selected.clear(); mark(); };
for (const b of document.querySelectorAll("[data-folder]")) {
  b.onclick = () => {
    folder = b.dataset.folder; limit = 120; anchor = 0;
    for (const o of document.querySelectorAll("[data-folder]")) o.classList.toggle("on", o === b);
    draw();
  };
}
document.addEventListener("keydown", (e) => {
  if ($("view-photos").hidden) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") { e.preventDefault(); $("all").click(); }
  if (e.key === "Escape") $("none").click();
});

// ---------- 화면 전환 ----------
for (const b of document.querySelectorAll("[data-view]")) {
  b.onclick = () => { showView(b.dataset.view); if (b.dataset.view === "photos" && !photos.length) loadPhotos(); };
}
$("logo").onclick = () => showView("home");
$("viewer").onclick = () => $("viewer").close();

if (!manager || !WebCodecsVideoDecoder.isSupported) {
  $("connect").disabled = true;
  status("이 브라우저에서는 쓸 수 없어요. 크롬 또는 엣지에서 열어 주세요.");
}
