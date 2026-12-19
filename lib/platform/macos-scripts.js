"use strict";

const PLAYERS_JXA = `
function run(argv) {
  const out = [];
  const names = { "com.spotify.client": "Spotify", "com.apple.Music": "Music" };
  for (const id of argv) {
    try {
      const a = Application(id);
      if (!a.running()) continue;
      const state = String(a.playerState());
      const p = { id: id, name: names[id] || id, status: state === "playing" ? "playing" : state === "paused" ? "paused" : "stopped" };
      if (p.status !== "stopped") {
        const t = a.currentTrack();
        p.title = String(t.name() || "");
        p.artist = String(t.artist() || "");
        p.album = String(t.album() || "");
        p.position = Number(a.playerPosition()) || 0;
        const len = Number(t.duration()) || 0;
        p.duration = id === "com.spotify.client" ? len / 1000 : len;
        if (id === "com.spotify.client") {
          p.art = String(t.artworkUrl() || "");
          p.shuffle = Boolean(a.shuffling());
          p.repeat = a.repeating() ? "list" : "none";
        } else {
          p.art = t.artworks.length ? "music" : "";
          p.shuffle = Boolean(a.shuffleEnabled());
          p.repeat = { one: "track", all: "list" }[String(a.songRepeat())] || "none";
        }
      }
      out.push(p);
    } catch (e) {}
  }
  return JSON.stringify(out);
}`;

const CONTROL_JXA = `
function run(argv) {
  const id = argv[0], key = argv[1], pos = Number(argv[2]) || 0;
  const a = Application(id);
  const spotify = id === "com.spotify.client";
  if (key === "playpause") a.playpause();
  else if (key === "pause") a.pause();
  else if (key === "next") a.nextTrack();
  else if (key === "prev") a.previousTrack();
  else if (key === "stop") spotify ? a.pause() : a.stop();
  else if (key === "seek") a.playerPosition = pos;
  else if (key === "shuffle") spotify ? (a.shuffling = !a.shuffling()) : (a.shuffleEnabled = !a.shuffleEnabled());
  else if (key === "repeat") {
    if (spotify) a.repeating = !a.repeating();
    else a.songRepeat = { off: "all", all: "one", one: "off" }[String(a.songRepeat())] || "off";
  } else return "refused";
  return "ok";
}`;

const ART_APPLESCRIPT = `on run argv
  tell application "Music" to set d to raw data of artwork 1 of current track
  set f to open for access (POSIX file (item 1 of argv)) with write permission
  try
    set eof f to 0
    write d to f
  end try
  close access f
end run`;

const APPS_JXA = `
ObjC.import("AppKit");
function run() {
  const ws = $.NSWorkspace.sharedWorkspace;
  const text = (v) => (v && v.js !== undefined ? String(v.js || "") : "");
  const info = (a) => ({ pid: Number(a.processIdentifier), name: text(a.localizedName), id: text(a.bundleIdentifier), exe: text(a.executableURL.path), path: text(a.bundleURL.path) });
  const list = ws.runningApplications;
  const out = [];
  for (let i = 0; i < list.count; i++) {
    const a = list.objectAtIndex(i);
    if (Number(a.activationPolicy) === 0) out.push(info(a));
  }
  const f = ws.frontmostApplication;
  return JSON.stringify({ front: f && !f.isNil() ? info(f) : null, apps: out });
}`;

const ICON_JXA = `
ObjC.import("AppKit");
function run(argv) {
  const px = Number(argv[1]) || 96;
  const icon = $.NSWorkspace.sharedWorkspace.iconForFile(argv[0]);
  const png = (rep) => rep.representationUsingTypeProperties(4, $.NSDictionary.dictionary).base64EncodedStringWithOptions(0).js;
  try {
    return png(draw(icon, px));
  } catch (e) {
    icon.setSize({ width: px, height: px });
    return png($.NSBitmapImageRep.imageRepWithData(icon.TIFFRepresentation));
  }
}
function draw(icon, px) {
  const rep = $.NSBitmapImageRep.alloc.initWithBitmapDataPlanesPixelsWidePixelsHighBitsPerSampleSamplesPerPixelHasAlphaIsPlanarColorSpaceNameBytesPerRowBitsPerPixel(null, px, px, 8, 4, true, false, $.NSCalibratedRGBColorSpace, 0, 0);
  $.NSGraphicsContext.saveGraphicsState;
  $.NSGraphicsContext.setCurrentContext($.NSGraphicsContext.graphicsContextWithBitmapImageRep(rep));
  icon.drawInRectFromRectOperationFraction($.NSMakeRect(0, 0, px, px), $.NSMakeRect(0, 0, 0, 0), 2, 1);
  $.NSGraphicsContext.restoreGraphicsState;
  return rep;
}`;

const MEDIA_KEY_JXA = `
ObjC.import("AppKit");
ObjC.import("CoreGraphics");
function run(argv) {
  const code = Number(argv[0]);
  for (const down of [true, false]) {
    const e = $.NSEvent.otherEventWithTypeLocationModifierFlagsTimestampWindowNumberContextSubtypeData1Data2(14, { x: 0, y: 0 }, down ? 0xa00 : 0xb00, 0, 0, null, 8, (code << 16) | ((down ? 0xa : 0xb) << 8), -1);
    $.CGEventPost(0, e.CGEvent);
  }
}`;

const MOUSE_JXA = `
ObjC.import("Foundation");
ObjC.import("CoreGraphics");
try {
  ObjC.bindFunction("CGEventCreateScrollWheelEvent2", ["void *", ["void *", "uint32", "uint32", "int32", "int32", "int32"]]);
} catch (e) {}
const held = [false, false, false];
const DOWN = [1, 3, 25], UP = [2, 4, 26], DRAG = [6, 7, 27];
const where = () => $.CGEventGetLocation($.CGEventCreate(null));
const post = (type, at, button, count) => {
  const e = $.CGEventCreateMouseEvent(null, type, at, button);
  if (count) $.CGEventSetIntegerValueField(e, 1, count);
  $.CGEventPost(0, e);
};
const play = (o) => {
  const at = where();
  if (o.k === "move") {
    const b = held.indexOf(true);
    post(b >= 0 ? DRAG[b] : 5, { x: at.x + o.dx, y: at.y + o.dy }, Math.max(0, b), 0);
  } else if (o.k === "click") {
    for (let i = 1; i <= o.n; i++) {
      post(DOWN[o.b], at, o.b, i);
      post(UP[o.b], at, o.b, i);
    }
  } else if (o.k === "btn") {
    held[o.b] = o.down;
    post(o.down ? DOWN[o.b] : UP[o.b], at, o.b, 1);
  } else if (o.k === "wheel") $.CGEventPost(0, $.CGEventCreateScrollWheelEvent2(null, 0, 2, Math.round(o.dy / 3), Math.round(-o.dx / 3), 0));
};
function run() {
  const input = $.NSFileHandle.fileHandleWithStandardInput;
  let rest = "";
  for (;;) {
    const data = input.availableData;
    if (Number(data.length) === 0) return;
    rest += $.NSString.alloc.initWithDataEncoding(data, 4).js;
    const lines = rest.split("\\n");
    rest = lines.pop();
    for (const line of lines) {
      try {
        JSON.parse(line).forEach(play);
      } catch (e) {}
    }
  }
}`;

module.exports = { PLAYERS_JXA, CONTROL_JXA, ART_APPLESCRIPT, APPS_JXA, ICON_JXA, MEDIA_KEY_JXA, MOUSE_JXA };
