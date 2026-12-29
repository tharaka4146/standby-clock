import { firebaseConfig, isFirebaseConfigured } from "./firebase-config.js";

const $ = (selector) => document.querySelector(selector);
const elements = {
  app: $("#app"),
  pages: $("#pages"),
  mainPage: $("#mainPage"),
  analogClock: $("#analogClock"),
  clockMarks: $("#clockMarks"),
  clockNumbers: $("#clockNumbers"),
  hourHand: $("#hourHand"),
  minuteHand: $("#minuteHand"),
  secondHand: $("#secondHand"),
  clockWidget: $("#clockWidget"),
  todoWidget: $("#todoWidget"),
  standbyTodos: $("#standbyTodos"),
  todoCount: $("#todoCount"),
  completedPreview: $("#completedPreview"),
  calendar: $("#calendar"),
  digitalClock: $("#digitalClock"),
  digitalTime: $("#digitalTime"),
  digitalPeriod: $("#digitalPeriod"),
  pageDots: [...document.querySelectorAll(".dot")],
  managerDialog: $("#managerDialog"),
  manageButton: $("#manageButton"),
  closeManager: $("#closeManager"),
  todoForm: $("#todoForm"),
  todoInput: $("#todoInput"),
  managerList: $("#managerList"),
  managerCount: $("#managerCount"),
  emptyMessage: $("#emptyMessage"),
  authButton: $("#authButton"),
  accountName: $("#accountName"),
  accountHelp: $("#accountHelp"),
  syncState: $("#syncState"),
  fullscreenButton: $("#fullscreenButton"),
  timerPage: $("#timerPage"),
  timerOutput: $("#timerOutput"),
  timerLabel: $("#timerLabel"),
  timerHint: $("#timerHint"),
  timerClockTime: $("#timerClockTime"),
  timerClockPeriod: $("#timerClockPeriod"),
  toast: $("#toast"),
};

const STORAGE_KEY = "standby.todos.v1";
const defaultTimerSeconds = 120;
let todos = loadLocalTodos();
let currentUser = null;
let firebase = null;
let unsubscribeTodos = null;
let timerDeadline = null;
let timerInterval = null;
let timerResetTimeout = null;
let selectedTimerSeconds = defaultTimerSeconds;
let audioContext = null;
let audioKeepAlive = null;
let wakeLock = null;
let toastTimeout = null;
let controlsTimeout = null;

function createClockMarks() {
  const fragment = document.createDocumentFragment();
  for (let index = 0; index < 60; index += 1) {
    const mark = document.createElement("i");
    mark.className = [
      "clock-mark",
      index % 5 === 0 && "major",
      index % 15 === 0 && "quarter",
    ].filter(Boolean).join(" ");
    mark.style.transform = `translateX(-50%) rotate(${index * 6}deg)`;
    fragment.append(mark);
  }
  elements.clockMarks.append(fragment);

  const numbers = document.createDocumentFragment();
  for (let value = 1; value <= 12; value += 1) {
    const number = document.createElement("span");
    const angle = value * 30 * (Math.PI / 180);
    number.className = "clock-number";
    number.textContent = value;
    number.style.left = `${50 + Math.sin(angle) * 38}%`;
    number.style.top = `${50 - Math.cos(angle) * 38}%`;
    numbers.append(number);
  }
  elements.clockNumbers.append(numbers);
}

function updateTime() {
  const now = new Date();
  const milliseconds = now.getMilliseconds();
  const seconds = now.getSeconds() + milliseconds / 1000;
  const minutes = now.getMinutes() + seconds / 60;
  const hours = (now.getHours() % 12) + minutes / 60;

  elements.secondHand.style.transform = `rotate(${seconds * 6}deg)`;
  elements.minuteHand.style.transform = `rotate(${minutes * 6}deg)`;
  elements.hourHand.style.transform = `rotate(${hours * 30}deg)`;

  const parts = new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).formatToParts(now);
  const formattedTime = parts
    .filter((part) => part.type === "hour" || part.type === "minute" || part.type === "literal")
    .map((part) => part.value)
    .join("")
    .trim();
  const formattedPeriod = parts.find((part) => part.type === "dayPeriod")?.value ?? "";
  elements.digitalTime.textContent = formattedTime;
  elements.digitalPeriod.textContent = formattedPeriod;
  elements.timerClockTime.textContent = formattedTime;
  elements.timerClockPeriod.textContent = formattedPeriod;

  requestAnimationFrame(updateTime);
}

function renderCalendar(date = new Date()) {
  const year = date.getFullYear();
  const month = date.getMonth();
  const firstDay = new Date(year, month, 1);
  const monthName = new Intl.DateTimeFormat("en-US", { month: "long" }).format(date);
  const weekdays = ["M", "T", "W", "T", "F", "S", "S"];

  const cells = weekdays.map((day, index) =>
    `<span class="weekday${index > 4 ? " weekend" : ""}">${day}</span>`);
  const leadingBlanks = (firstDay.getDay() + 6) % 7;
  for (let index = 0; index < 42; index += 1) {
    const cellDate = new Date(year, month, index - leadingBlanks + 1);
    const inCurrentMonth = cellDate.getFullYear() === year && cellDate.getMonth() === month;
    const today = inCurrentMonth && cellDate.getDate() === date.getDate();
    const weekend = cellDate.getDay() === 0 || cellDate.getDay() === 6;
    const classes = [
      "calendar-day",
      !inCurrentMonth && "outside-month",
      today && "today",
      weekend && "weekend",
    ]
      .filter(Boolean)
      .join(" ");
    cells.push(`<span class="${classes}" aria-label="${cellDate.toDateString()}">${cellDate.getDate()}</span>`);
  }

  elements.calendar.innerHTML = `
    <h2 class="calendar-month">${monthName}</h2>
    <div class="calendar-grid">${cells.join("")}</div>
  `;
}

function normalizeTodo(todo) {
  const createdAt = toDate(todo.createdAt) ?? new Date();
  const completedAt = toDate(todo.completedAt);
  return {
    id: String(todo.id ?? crypto.randomUUID()),
    text: String(todo.text ?? "").trim(),
    completed: Boolean(todo.completed),
    createdAt: createdAt.toISOString(),
    completedAt: completedAt?.toISOString() ?? null,
    updatedAt: (toDate(todo.updatedAt) ?? createdAt).toISOString(),
  };
}

function toDate(value) {
  if (!value) return null;
  if (value instanceof Date) return value;
  if (typeof value.toDate === "function") return value.toDate();
  if (typeof value.seconds === "number") return new Date(value.seconds * 1000);
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function loadLocalTodos() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]").map(normalizeTodo);
  } catch {
    return [];
  }
}

function saveLocalTodos() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(todos));
}

function sortedTodos() {
  return [...todos].sort((a, b) => {
    if (a.completed !== b.completed) return Number(a.completed) - Number(b.completed);
    const aDate = new Date(a.completed ? a.completedAt ?? a.updatedAt : a.createdAt);
    const bDate = new Date(b.completed ? b.completedAt ?? b.updatedAt : b.createdAt);
    return bDate - aDate;
  });
}

function escapeHtml(text) {
  const node = document.createElement("div");
  node.textContent = text;
  return node.innerHTML;
}

function formatTodoDate(todo) {
  const date = new Date(todo.completedAt ?? todo.createdAt);
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" }).format(date);
}

function renderTodos() {
  const sorted = sortedTodos();
  const active = sorted.filter((todo) => !todo.completed);
  const completed = sorted.filter((todo) => todo.completed);
  const hasActive = active.length > 0;

  elements.mainPage.classList.toggle("has-todos", hasActive);
  elements.clockWidget.classList.toggle("is-hidden", hasActive);
  elements.todoWidget.classList.toggle("is-hidden", !hasActive);
  elements.digitalClock.classList.toggle("is-hidden", !hasActive);
  elements.todoCount.textContent = `${active.length} OPEN`;

  elements.standbyTodos.innerHTML = active.slice(0, 5).map((todo) => `
    <li>
      <button class="standby-check" data-action="toggle" data-id="${todo.id}" aria-label="Complete ${escapeHtml(todo.text)}"></button>
      <span class="todo-text">${escapeHtml(todo.text)}</span>
    </li>
  `).join("");

  elements.completedPreview.innerHTML = completed.length
    ? `<strong>COMPLETED</strong>${completed.slice(0, 2).map((todo) =>
        `<p>${escapeHtml(todo.text)} · ${formatTodoDate(todo)}</p>`).join("")}`
    : "";

  elements.managerList.innerHTML = sorted.map((todo) => `
    <li class="manager-item${todo.completed ? " is-complete" : ""}">
      <input class="manager-checkbox" type="checkbox" data-action="toggle" data-id="${todo.id}"
        aria-label="Mark ${escapeHtml(todo.text)} ${todo.completed ? "incomplete" : "complete"}"
        ${todo.completed ? "checked" : ""} />
      <div class="manager-item-text">
        <strong>${escapeHtml(todo.text)}</strong>
        <small>${todo.completed ? "Completed" : "Added"} ${formatTodoDate(todo)}</small>
      </div>
      <div class="item-actions">
        <button data-action="edit" data-id="${todo.id}" aria-label="Edit ${escapeHtml(todo.text)}">Edit</button>
        <button class="delete-button" data-action="delete" data-id="${todo.id}" aria-label="Delete ${escapeHtml(todo.text)}">Delete</button>
      </div>
    </li>
  `).join("");

  elements.managerCount.textContent = `${active.length} open · ${completed.length} completed`;
  elements.emptyMessage.hidden = sorted.length > 0;
}

async function addTodo(text) {
  const cleanText = text.trim();
  if (!cleanText) return;
  const todo = normalizeTodo({ id: crypto.randomUUID(), text: cleanText });
  if (firebase && currentUser) {
    await firebase.setDoc(firebase.doc(firebase.db, "users", currentUser.uid, "todos", todo.id), {
      text: todo.text,
      completed: false,
      createdAt: firebase.serverTimestamp(),
      completedAt: null,
      updatedAt: firebase.serverTimestamp(),
    });
  } else {
    todos.push(todo);
    saveLocalTodos();
    renderTodos();
  }
}

async function updateTodo(id, changes) {
  if (firebase && currentUser) {
    const payload = { ...changes, updatedAt: firebase.serverTimestamp() };
    if ("completed" in changes) {
      payload.completedAt = changes.completed ? firebase.serverTimestamp() : null;
    }
    await firebase.updateDoc(firebase.doc(firebase.db, "users", currentUser.uid, "todos", id), payload);
  } else {
    todos = todos.map((todo) => todo.id === id
      ? normalizeTodo({
          ...todo,
          ...changes,
          completedAt: "completed" in changes ? (changes.completed ? new Date() : null) : todo.completedAt,
          updatedAt: new Date(),
        })
      : todo);
    saveLocalTodos();
    renderTodos();
  }
}

async function deleteTodo(id) {
  if (firebase && currentUser) {
    await firebase.deleteDoc(firebase.doc(firebase.db, "users", currentUser.uid, "todos", id));
  } else {
    todos = todos.filter((todo) => todo.id !== id);
    saveLocalTodos();
    renderTodos();
  }
}

async function handleTodoAction(event) {
  const control = event.target.closest("[data-action]");
  if (!control) return;
  const isCheckbox = control.matches('input[type="checkbox"]');
  if ((isCheckbox && event.type === "click") || (!isCheckbox && event.type === "change")) return;
  const todo = todos.find((item) => item.id === control.dataset.id);
  if (!todo) return;
  const action = control.dataset.action;

  try {
    if (action === "toggle") await updateTodo(todo.id, { completed: !todo.completed });
    if (action === "delete" && window.confirm(`Delete “${todo.text}”?`)) await deleteTodo(todo.id);
    if (action === "edit") {
      const nextText = window.prompt("Edit todo", todo.text)?.trim();
      if (nextText && nextText !== todo.text) await updateTodo(todo.id, { text: nextText });
    }
  } catch (error) {
    showToast(error.message || "Could not update todo");
  }
}

async function initializeFirebase() {
  if (!isFirebaseConfigured) {
    elements.authButton.disabled = true;
    return;
  }

  try {
    const [appModule, authModule, firestoreModule] = await Promise.all([
      import("https://www.gstatic.com/firebasejs/11.2.0/firebase-app.js"),
      import("https://www.gstatic.com/firebasejs/11.2.0/firebase-auth.js"),
      import("https://www.gstatic.com/firebasejs/11.2.0/firebase-firestore.js"),
    ]);

    const app = appModule.initializeApp(firebaseConfig);
    const auth = authModule.getAuth(app);
    const db = firestoreModule.getFirestore(app);
    firebase = { ...authModule, ...firestoreModule, auth, db };
    elements.authButton.disabled = false;

    authModule.onAuthStateChanged(auth, async (user) => {
      currentUser = user;
      unsubscribeTodos?.();
      unsubscribeTodos = null;

      if (!user) {
        todos = loadLocalTodos();
        elements.accountName.textContent = "Local mode";
        elements.accountHelp.textContent = "Sign in to sync todos across your devices.";
        elements.authButton.textContent = "Sign in with Google";
        elements.syncState.textContent = "Saved on this device";
        renderTodos();
        return;
      }

      elements.accountName.textContent = user.displayName || user.email || "Google account";
      elements.accountHelp.textContent = user.email || "Todos sync in real time.";
      elements.authButton.textContent = "Sign out";
      elements.syncState.textContent = "Connecting…";

      const localTodos = loadLocalTodos();
      if (localTodos.length) {
        const batch = firestoreModule.writeBatch(db);
        localTodos.forEach((todo) => {
          const reference = firestoreModule.doc(db, "users", user.uid, "todos", todo.id);
          batch.set(reference, {
            text: todo.text,
            completed: todo.completed,
            createdAt: firestoreModule.Timestamp.fromDate(new Date(todo.createdAt)),
            completedAt: todo.completedAt ? firestoreModule.Timestamp.fromDate(new Date(todo.completedAt)) : null,
            updatedAt: firestoreModule.serverTimestamp(),
          }, { merge: true });
        });
        await batch.commit();
        localStorage.removeItem(STORAGE_KEY);
      }

      const collectionRef = firestoreModule.collection(db, "users", user.uid, "todos");
      unsubscribeTodos = firestoreModule.onSnapshot(collectionRef, (snapshot) => {
        todos = snapshot.docs.map((document) => normalizeTodo({ id: document.id, ...document.data() }));
        elements.syncState.textContent = "Synced with Firebase";
        renderTodos();
      }, (error) => {
        elements.syncState.textContent = "Sync unavailable";
        showToast(error.message);
      });
    });
  } catch (error) {
    elements.authButton.disabled = true;
    elements.syncState.textContent = "Firebase unavailable";
    showToast("Firebase could not load; local mode is active.");
    console.error(error);
  }
}

async function handleAuthentication() {
  if (!firebase) return;
  try {
    if (currentUser) {
      await firebase.signOut(firebase.auth);
      return;
    }
    const provider = new firebase.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });
    await firebase.signInWithPopup(firebase.auth, provider);
  } catch (error) {
    if (error.code === "auth/popup-blocked" || error.code === "auth/cancelled-popup-request") {
      const provider = new firebase.GoogleAuthProvider();
      await firebase.signInWithRedirect(firebase.auth, provider);
    } else if (error.code !== "auth/popup-closed-by-user") {
      showToast(error.message || "Sign-in failed");
    }
  }
}

function primeAudio() {
  if (!audioContext || audioContext.state === "closed") {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (AudioContext) audioContext = new AudioContext();
  }
  if (audioContext && audioContext.state !== "running") {
    return audioContext.resume().catch(() => undefined);
  }
  return Promise.resolve();
}

function startAudioKeepAlive() {
  if (!audioContext || audioKeepAlive) return;
  const oscillator = audioContext.createOscillator();
  const gain = audioContext.createGain();
  oscillator.frequency.value = 30;
  gain.gain.value = 0.00001;
  oscillator.connect(gain).connect(audioContext.destination);
  oscillator.start();
  audioKeepAlive = oscillator;
}

function stopAudioKeepAlive() {
  audioKeepAlive?.stop();
  audioKeepAlive = null;
}

async function playDing() {
  await primeAudio();
  if (!audioContext) return;
  const now = audioContext.currentTime;

  const strikeBell = (startTime) => {
    [
      { frequency: 659.25, volume: 0.3 },
      { frequency: 1318.5, volume: 0.04 },
    ].forEach(({ frequency, volume }) => {
      const oscillator = audioContext.createOscillator();
      const gain = audioContext.createGain();
      oscillator.type = "sine";
      oscillator.frequency.setValueAtTime(frequency, startTime);
      gain.gain.setValueAtTime(0.0001, startTime);
      gain.gain.exponentialRampToValueAtTime(volume, startTime + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.55);
      oscillator.connect(gain).connect(audioContext.destination);
      oscillator.start(startTime);
      oscillator.stop(startTime + 0.57);
    });
  };

  strikeBell(now);
  strikeBell(now + 0.42);
}

async function requestWakeLock() {
  if (!("wakeLock" in navigator) || document.visibilityState !== "visible") return;
  try {
    wakeLock = await navigator.wakeLock.request("screen");
    wakeLock.addEventListener("release", () => { wakeLock = null; });
  } catch {
    wakeLock = null;
  }
}

function formatDuration(totalSeconds) {
  const safeSeconds = Math.max(0, totalSeconds);
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  const seconds = safeSeconds % 60;
  if (hours) return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function renderTimer(seconds = selectedTimerSeconds) {
  elements.timerOutput.textContent = formatDuration(seconds);
}

function startTimer() {
  primeAudio();
  startAudioKeepAlive();
  requestWakeLock();
  clearTimeout(timerResetTimeout);
  selectedTimerSeconds = defaultTimerSeconds;
  const timerDurationMs = defaultTimerSeconds * 1000;
  timerDeadline = Date.now() + timerDurationMs;
  clearInterval(timerInterval);
  elements.timerPage.classList.remove("is-flashing");
  elements.timerOutput.style.setProperty("--timer-progress", "0%");
  elements.timerOutput.classList.remove("is-done");
  elements.timerOutput.classList.add("is-running");
  elements.timerOutput.setAttribute("aria-label", "Reset rest timer");
  elements.timerLabel.textContent = "RESTING";
  elements.timerHint.textContent = "TAP TIME TO RESET";

  const tick = () => {
    if (audioContext?.state !== "running") primeAudio();
    const remainingMs = Math.max(0, timerDeadline - Date.now());
    const remaining = Math.ceil(remainingMs / 1000);
    const progress = Math.min(100, ((timerDurationMs - remainingMs) / timerDurationMs) * 100);
    elements.timerOutput.style.setProperty("--timer-progress", `${progress}%`);
    renderTimer(remaining);
    if (remaining === 0) finishTimer();
  };
  tick();
  timerInterval = window.setInterval(tick, 250);
}

function finishTimer() {
  clearInterval(timerInterval);
  timerInterval = null;
  timerDeadline = null;
  elements.timerOutput.classList.remove("is-running");
  elements.timerOutput.classList.add("is-done");
  elements.timerPage.classList.remove("is-flashing");
  void elements.timerPage.offsetWidth;
  elements.timerPage.classList.add("is-flashing");
  elements.timerOutput.setAttribute("aria-label", "Reset rest timer");
  elements.timerLabel.textContent = "DONE";
  elements.timerHint.textContent = "TAP TIME TO RESET";
  playDing();
  navigator.vibrate?.([100, 150, 100]);
  clearTimeout(timerResetTimeout);
  timerResetTimeout = window.setTimeout(resetTimer, 1300);
}

function resetTimer() {
  clearInterval(timerInterval);
  clearTimeout(timerResetTimeout);
  timerInterval = null;
  timerResetTimeout = null;
  timerDeadline = null;
  selectedTimerSeconds = defaultTimerSeconds;
  elements.timerPage.classList.remove("is-flashing");
  elements.timerOutput.style.removeProperty("--timer-progress");
  elements.timerOutput.classList.remove("is-running", "is-done");
  elements.timerOutput.setAttribute("aria-label", "Start rest timer");
  elements.timerLabel.textContent = "REST TIMER";
  elements.timerHint.textContent = "TAP TIME TO START";
  renderTimer(defaultTimerSeconds);
  stopAudioKeepAlive();
  wakeLock?.release();
}

function toggleTimer() {
  if (timerDeadline || elements.timerOutput.classList.contains("is-done")) {
    resetTimer();
  } else {
    startTimer();
  }
}

function updatePageDots() {
  const page = Math.round(elements.pages.scrollLeft / elements.pages.clientWidth);
  elements.pageDots.forEach((dot, index) => dot.classList.toggle("is-active", index === page));
}

async function enterFullscreen() {
  primeAudio();
  requestWakeLock();
  try {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen?.();
    else await document.exitFullscreen?.();
  } catch {
    showToast("Use Add to Home Screen for full-screen mode on iPhone.");
  }
}

function showToast(message) {
  clearTimeout(toastTimeout);
  elements.toast.textContent = message;
  elements.toast.classList.add("is-visible");
  toastTimeout = window.setTimeout(() => elements.toast.classList.remove("is-visible"), 3200);
}

function revealControls() {
  clearTimeout(controlsTimeout);
  elements.app.classList.add("controls-visible");
  controlsTimeout = window.setTimeout(() => {
    if (!elements.managerDialog.open) elements.app.classList.remove("controls-visible");
  }, 2800);
}

function bindEvents() {
  elements.manageButton.addEventListener("click", () => elements.managerDialog.showModal());
  elements.closeManager.addEventListener("click", () => elements.managerDialog.close());
  elements.managerDialog.addEventListener("click", (event) => {
    if (event.target === elements.managerDialog) elements.managerDialog.close();
  });
  elements.todoForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      await addTodo(elements.todoInput.value);
      elements.todoForm.reset();
      elements.todoInput.focus();
    } catch (error) {
      showToast(error.message || "Could not add todo");
    }
  });
  elements.managerList.addEventListener("click", handleTodoAction);
  elements.managerList.addEventListener("change", handleTodoAction);
  elements.standbyTodos.addEventListener("click", handleTodoAction);
  elements.authButton.addEventListener("click", handleAuthentication);
  elements.fullscreenButton.addEventListener("click", enterFullscreen);
  elements.timerOutput.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    toggleTimer();
  });
  elements.timerOutput.addEventListener("click", (event) => {
    if (event.detail === 0) toggleTimer();
  });
  elements.pages.addEventListener("scroll", updatePageDots, { passive: true });
  elements.pageDots.forEach((dot) => {
    dot.addEventListener("click", () => elements.pages.scrollTo({
      left: Number(dot.dataset.page) * elements.pages.clientWidth,
      behavior: "smooth",
    }));
  });
  document.addEventListener("pointerdown", primeAudio, { once: true });
  elements.app.addEventListener("pointerdown", revealControls);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && timerDeadline) {
      requestWakeLock();
      primeAudio();
    }
  });
  window.addEventListener("resize", updatePageDots);
}

function registerServiceWorker() {
  if ("serviceWorker" in navigator && location.protocol !== "file:") {
    navigator.serviceWorker.register("./sw.js").catch(console.error);
  }
}

createClockMarks();
renderCalendar();
renderTodos();
renderTimer();
bindEvents();
initializeFirebase();
registerServiceWorker();
requestAnimationFrame(updateTime);
revealControls();

window.setInterval(() => renderCalendar(), 60_000);
