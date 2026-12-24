"use strict";
const $ = (id) => document.getElementById(id),
  key = "drive-countdown-v1",
  money = (c) =>
    new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
    }).format(c / 100),
  calendarDay = (d = new Date()) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`,
  dateFromDay = (s) => {
    const [year, month, date] = s.split("-").map(Number);
    return new Date(year, month - 1, date, 12);
  },
  previousDay = (s) => {
    const d = dateFromDay(s);
    d.setDate(d.getDate() - 1);
    return calendarDay(d);
  },
  day = (d = new Date()) =>
    d.getHours() * 60 + d.getMinutes() < startMinutes(state.dayStart)
      ? previousDay(calendarDay(d))
      : calendarDay(d),
  week = (s = day()) => {
    let d = dateFromDay(s);
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    return calendarDay(d);
  };
function validStartTime(value) {
  return typeof value === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
}
function startMinutes(value) {
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}
function entryMinutes(entry) {
  if (entry.minute !== undefined) return entry.minute;
  const match = entry.time.trim().match(/^(\d{1,2}):(\d{2})(?::[0-5]\d)?(?:\s*([ap])\.?m\.?)?$/i);
  if (!match) return null;
  let hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (minutes > 59 || (match[3] ? hours < 1 || hours > 12 : hours > 23)) return null;
  if (match[3]) hours = hours % 12 + (match[3].toLowerCase() === "p" ? 12 : 0);
  return hours * 60 + minutes;
}
function entryDay(entry) {
  const minutes = entryMinutes(entry);
  return minutes !== null && minutes < startMinutes(state.dayStart)
    ? previousDay(entry.date)
    : entry.date;
}
function normalizeState(value) {
  return { ...value, dayStart: value.dayStart === undefined ? "04:00" : value.dayStart };
}
const localMode =
  location.hostname === "127.0.0.1" && location.port === "8765";
let localToken;
if (localMode) {
  const fragmentToken = new URLSearchParams(location.hash.slice(1)).get("local");
  if (fragmentToken) {
    sessionStorage.setItem("drive-local-token", fragmentToken);
    history.replaceState(null, "", location.pathname);
  }
  localToken = sessionStorage.getItem("drive-local-token");
}
function localRequest(method, body) {
  if (!localToken) throw new Error("Open Drive Countdown from the Android app.");
  const request = new XMLHttpRequest();
  request.open(method, "/api/state", false);
  request.setRequestHeader("X-Drive-Token", localToken);
  if (body !== undefined) {
    request.setRequestHeader("Content-Type", "application/json");
    request.setRequestHeader("X-State-Version", localVersion);
  }
  request.send(body);
  if (request.status === 409)
    throw new Error("Data changed in another tab. Reopen the app before trying again.");
  if (request.status !== 200 && request.status !== 204)
    throw new Error("Local storage request failed: " + request.status);
  localVersion = request.getResponseHeader("X-State-Version");
  return request.status === 204 ? null : request.responseText;
}
let localVersion;
let state = { daily: 20000, weekly: 100000, speak: true, dayStart: "04:00", entries: [] };
let readFailed = false;
try {
  let s = localMode ? localRequest("GET") : localStorage.getItem(key);
  if (s) {
    const loaded = JSON.parse(s);
    if (!validState(loaded)) throw new Error("Invalid saved data");
    state = normalizeState(loaded);
  }
} catch (e) {
  readFailed = true;
  alert(
    "Saved data could not be read. Reopen the app or restore a backup. Changes cannot be saved until the data is available.",
  );
}
let savedState = JSON.stringify(state);
const sum = (a) => a.reduce((s, e) => s + e.cents, 0);
function save(restoring = false) {
  try {
    if (readFailed && !restoring) throw new Error("Saved data was not read");
    const data = JSON.stringify(state);
    if (localMode) localRequest("PUT", data);
    else localStorage.setItem(key, data);
    savedState = data;
    readFailed = false;
    return true;
  } catch (e) {
    state = JSON.parse(savedState);
    sync();
    render();
    $("status").textContent = "Changes were not saved.";
    alert(
      e.message.startsWith("Data changed")
        ? e.message
        : "Changes were not saved. Reopen the app and check storage before trying again.",
    );
    return false;
  }
}
function say(s) {
  $("status").textContent = s;
  if (state.speak && "speechSynthesis" in window) {
    speechSynthesis.cancel();
    speechSynthesis.speak(new SpeechSynthesisUtterance(s));
  }
}
function today() {
  const current = day();
  return state.entries.filter((e) => entryDay(e) === current);
}
function render() {
  let d = day(),
    weekStart = week(d),
    t = sum(state.entries.filter((e) => entryDay(e) === d)),
    r = state.daily - t,
    w = sum(state.entries.filter((e) => entryDay(e) >= weekStart && entryDay(e) <= d));
  $("date").textContent = dateFromDay(d).toLocaleDateString(undefined, {
    dateStyle: "full",
  });
  $("caption").textContent =
    r < 0 ? "ABOVE TODAY’S GOAL" : r === 0 ? "GOAL REACHED" : "REMAINING TODAY";
  $("remaining").textContent = money(Math.abs(r));
  $("progress").value = Math.min(100, (t / state.daily) * 100);
  $("totals").textContent = `${money(t)} earned / ${money(state.daily)} goal`;
  $("weekly").textContent =
    `Week: ${money(w)} earned · ${money(Math.max(0, state.weekly - w))} remaining`;
  let p = $("period").value,
    specific = $("pickdate").value;
  let a = state.entries.filter((e) => {
    const date = entryDay(e);
    return specific
      ? date === specific
      : p === "today"
        ? date === d
        : p === "week"
          ? date >= weekStart && date <= d
          : p === "month"
            ? date.slice(0, 7) === d.slice(0, 7)
            : p === "year"
              ? date.slice(0, 4) === d.slice(0, 4)
              : true;
  });
  const reviewCount = state.entries.filter((e) => entryMinutes(e) === null).length;
  $("reviewtimes").textContent = reviewCount
    ? `${reviewCount} ${reviewCount === 1 ? "entry has" : "entries have"} an unrecognized time. The recorded date was kept; review it in All time history.`
    : "";
  $("historytotal").textContent = `${money(sum(a))} · ${a.length} entries`;
  let groups = {};
  a.forEach((e) => (groups[e.type] = (groups[e.type] || 0) + e.cents));
  $("breakdown").textContent = Object.entries(groups)
    .map(([k, v]) => `${k}: ${money(v)}`)
    .join(" · ");
  $("log").replaceChildren();
  [...a].reverse().forEach((e) => {
    let row = document.createElement("div"),
      s = document.createElement("span"),
      b = document.createElement("button"),
      edit = document.createElement("button");
    s.textContent = `${entryDay(e)} ${e.time} · ${e.type} · ${money(e.cents)}${entryMinutes(e) === null ? " · time needs review" : ""}`;
    b.textContent = "Delete";
    b.onclick = () => {
      if (confirm("Delete this entry?")) {
        state.entries = state.entries.filter((x) => x.id !== e.id);
        if (!save()) return;
        render();
      }
    };
    edit.textContent = "Edit";
    edit.onclick = () => {
      let v = prompt("Correct dollar amount", e.cents / 100);
      let cents = Math.round(Number(v) * 100);
      if (v !== null && Number.isSafeInteger(cents) && cents > 0) {
        e.cents = cents;
        if (!save()) return;
        render();
      }
    };
    row.append(s, edit);
    if (entryMinutes(e) === null) {
      const fix = document.createElement("button");
      fix.textContent = "Fix date/time";
      fix.onclick = () => {
        const date = prompt("Actual calendar date (YYYY-MM-DD)", e.date);
        if (date === null) return;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || calendarDay(dateFromDay(date)) !== date) {
          say("Enter a valid calendar date.");
          return;
        }
        const time = prompt("Actual local time (24-hour HH:MM)");
        if (time === null) return;
        if (!validStartTime(time)) {
          say("Enter a valid time in 24-hour HH:MM format.");
          return;
        }
        e.date = date;
        e.time = time;
        e.minute = startMinutes(time);
        if (!save()) return;
        render();
        say("Entry date and time corrected.");
      };
      row.append(fix);
    }
    row.append(b);
    $("log").append(row);
  });
}
function add(type, v) {
  let c = Math.round(Number(v) * 100);
  if (!Number.isSafeInteger(c) || c <= 0) {
    say("Enter a valid positive amount.");
    return false;
  }
  const now = new Date();
  state.entries.push({
    id: crypto.randomUUID(),
    date: calendarDay(now),
    minute: now.getHours() * 60 + now.getMinutes(),
    time: now.toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    }),
    type,
    cents: c,
  });
  if (!save()) return false;
  render();
  let r = state.daily - sum(today());
  say(
    `${money(c)} recorded. ${money(Math.abs(r))} ${r < 0 ? "above your goal" : "remaining"}.`,
  );
  return true;
}
function undo() {
  let a = today();
  if (!a.length) {
    say("No entries today.");
    return false;
  }
  let e = a[a.length - 1];
  state.entries = state.entries.filter((x) => x.id !== e.id);
  if (!save()) return false;
  render();
  say(`${money(e.cents)} removed.`);
  return true;
}
const words = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
};
function num(s) {
  s = s.trim();
  if (/^\d+(\.\d+)?$/.test(s)) return +s;
  let n = 0;
  for (let w of s.split(/[ -]+/)) {
    if (w === "and") continue;
    if (w === "hundred") n = (n || 1) * 100;
    else if (w in words) n += words[w];
    else if (/^\d+$/.test(w)) n += +w;
    else return NaN;
  }
  return n;
}
function parse(s) {
  s = s.toLowerCase().replace(/[$,]/g, "").trim();
  if (s === "undo") {
    return undo();
  }
  if (/^(remaining|balance|how much.*)$/.test(s)) {
    say(`${money(Math.max(0, state.daily - sum(today())))} remaining.`);
    return true;
  }
  let type = /cash.*tip|tip.*cash/.test(s)
    ? "Cash tip"
    : /cash/.test(s)
      ? "Cash ride"
      : /tip/.test(s)
        ? "App tip"
        : /roadie/.test(s)
          ? "Roadie"
          : /door\s?dash/.test(s)
            ? "DoorDash"
            : /eats/.test(s)
              ? "Uber Eats"
              : /delivery/.test(s)
                ? "Other delivery"
                : /bonus|incentive/.test(s)
                  ? "Bonus"
                  : "Uber ride";
  let clean = s
    .replace(
      /\b(set|my|daily|weekly|income|goal|to|add|record|uber|ride|cash|tip|app|delivery|eats|doordash|door dash|roadie|bonus|incentive)\b/g,
      " ",
    )
    .replace(/\s+/g, " ")
    .trim();
  let m = clean.match(/^(.+?)\s+dollars?(?:\s+(?:and\s+)?(.+?)\s+cents?)?$/),
    v;
  if (m) v = num(m[1]) + (m[2] ? num(m[2]) / 100 : 0);
  else if (/ cents?$/.test(clean)) v = num(clean.replace(/ cents?$/, "")) / 100;
  else if (clean.includes(" point ")) {
    let [a, b] = clean.split(" point ");
    v = Number(
      num(a) +
        "." +
        b
          .split(" ")
          .map((x) => (x in words ? words[x] : x))
          .join(""),
    );
  } else v = num(clean);
  if (!Number.isFinite(v) || v <= 0) {
    say("Amount not recognized. Try ride 12.50.");
    return false;
  }
  if (/\bgoal\b/.test(s)) {
    const cents = Math.round(v * 100);
    if (!Number.isSafeInteger(cents) || cents <= 0) {
      say("Enter a valid positive goal.");
      return false;
    }
    state[/weekly/.test(s) ? "weekly" : "daily"] = cents;
    if (!save()) return false;
    sync();
    render();
    say("Goal set to " + money(Math.round(v * 100)));
    return true;
  }
  return add(type, v);
}
function sync() {
  $("daily").value = state.daily / 100;
  $("weekgoal").value = state.weekly / 100;
  $("speak").checked = state.speak;
  $("daystart").value = state.dayStart;
}
$("add").onclick = () => {
  if (add($("type").value, $("amount").value)) $("amount").value = "";
};
$("parse").onclick = () => {
  if (parse($("voice").value)) $("voice").value = "";
};
$("voice").onkeydown = (e) => {
  if (e.key === "Enter") $("parse").click();
};
$("undo").onclick = undo;
$("savedaystart").onclick = () => {
  const value = $("daystart").value;
  if (!validStartTime(value)) {
    say("Enter a valid day start time.");
    return;
  }
  state.dayStart = value;
  if (!save()) return;
  render();
  say("Day start saved.");
};
$("savegoals").onclick = () => {
  let a = Number($("daily").value),
    b = Number($("weekgoal").value);
  let daily = Math.round(a * 100),
    weekly = Math.round(b * 100);
  if (Number.isSafeInteger(daily) && daily > 0 && Number.isSafeInteger(weekly) && weekly > 0) {
    state.daily = daily;
    state.weekly = weekly;
    if (!save()) {
      sync();
      return;
    }
    render();
    say("Goals saved.");
  } else say("Enter positive goals.");
};
$("speak").onchange = () => {
  state.speak = $("speak").checked;
  if (!save()) sync();
};
$("period").onchange = () => {
  $("pickdate").value = "";
  render();
};
$("pickdate").onchange = render;
$("mic").onclick = () => {
  let SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) {
    $("status").textContent =
      "Use your keyboard microphone in the dictation field.";
    $("voice").focus();
    return;
  }
  try {
    let r = new SR();
    r.lang = "en-US";
    r.onstart = () => {
      $("status").textContent = "Listening…";
    };
    r.onresult = (e) => {
      $("voice").value = e.results[0][0].transcript;
      $("parse").click();
    };
    r.onerror = () => {
      $("status").textContent = "Voice unavailable. Try keyboard dictation.";
    };
    r.start();
  } catch (e) {
    $("status").textContent = "Try keyboard dictation.";
  }
};
function download(name, data, type) {
  let u = URL.createObjectURL(new Blob([data], { type })),
    a = document.createElement("a");
  a.href = u;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(u), 1000);
}
$("csv").onclick = () =>
  download(
    "drive-earnings.csv",
    "Date,Time,Category,Amount\n" +
      state.entries
        .map((e) =>
          [entryDay(e), e.time, e.type, (e.cents / 100).toFixed(2)]
            .map((v) => '"' + String(v).replaceAll('"', '""') + '"')
            .join(","),
        )
        .join("\n"),
    "text/csv",
  );
$("backup").onclick = () =>
  download(
    "drive-backup-" + day() + ".json",
    JSON.stringify(state),
    "application/json",
  );
$("restore").onclick = () => $("file").click();
function validState(s) {
  return (
    s !== null &&
    typeof s === "object" &&
    Number.isSafeInteger(s.daily) &&
    s.daily > 0 &&
    Number.isSafeInteger(s.weekly) &&
    s.weekly > 0 &&
    typeof s.speak === "boolean" &&
    (s.dayStart === undefined || validStartTime(s.dayStart)) &&
    Array.isArray(s.entries) &&
    s.entries.every(
      (e) =>
        e !== null &&
        typeof e === "object" &&
        typeof e.id === "string" &&
        typeof e.type === "string" &&
        typeof e.time === "string" &&
        (e.minute === undefined ||
          (Number.isInteger(e.minute) && e.minute >= 0 && e.minute < 1440)) &&
        typeof e.date === "string" &&
        /^\d{4}-\d{2}-\d{2}$/.test(e.date) &&
        Number.isSafeInteger(e.cents) &&
        e.cents > 0,
    )
  );
}
$("file").onchange = async () => {
  try {
    let s = JSON.parse(await $("file").files[0].text());
    if (!validState(s)) throw Error();
    if (confirm("Replace all current data with this backup?")) {
      state = normalizeState(s);
      if (save(true)) {
        sync();
        render();
      }
    }
  } catch (e) {
    alert("Invalid backup file.");
  }
  $("file").value = "";
};
let install;
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  install = e;
  $("install").hidden = false;
});
$("install").onclick = async () => {
  if (install) {
    await install.prompt();
    install = null;
    $("install").hidden = true;
  }
};
if (!localMode && "serviceWorker" in navigator)
  navigator.serviceWorker.register("./sw.js").catch(() => {});
if (localMode) {
  $("installhelp").hidden = true;
  $("datahelp").textContent =
    "Data is stored in the Android app. Uninstalling it removes that data; export backups regularly. Days start at the configured local time; weeks start Monday. Use only while safely parked. Enter tips separately only if not included in the ride amount.";
}
sync();
render();
if (readFailed) $("status").textContent = "Saved data is unavailable. Reopen the app or restore a backup.";
function scheduleRender() {
  setTimeout(() => {
    render();
    scheduleRender();
  }, 60000 - (Date.now() % 60000));
}
scheduleRender();
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) render();
});
