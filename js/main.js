// ---------- Assets ----------
const REPO = "https://github.com/15zenderb/Quizlet-Gravity-Game/blob/main/assets";
const PINNED = "https://github.com/15zenderb/Quizlet-Gravity-Game/blob/3ac77616a4f808c26577326c386ecaca3bd7e2ef/assets";
const RAW = "https://raw.githubusercontent.com/15zenderb/Quizlet-Gravity-Game/main/assets";

const ASSETS = {
  win: `${REPO}/sounds/Win.wav?raw=true`,
  explosion: `${REPO}/sounds/explosion.wav?raw=true`,
  correct: `${REPO}/sounds/correct.mp3?raw=true`,
  incorrect: `${REPO}/sounds/incorrect.mp3?raw=true`,
  menuBackground: `${RAW}/images/Astronaut%20background.jpg`,
  gameBackground: `${REPO}/images/Background.jpg?raw=true`,
  pauseBackground: `${REPO}/images/pause_background.jpg?raw=true`,
  asteroid: `${PINNED}/images/Asteroid.png?raw=true`,
  musicStart: `${RAW}/sounds/start%20screen%20music.wav`,
  musicGame: `${PINNED}/sounds/Ambiance.wav?raw=true`,
  soundPause: `${REPO}/sounds/pause.mp3?raw=true`,
  soundUnpause: `${REPO}/sounds/unpause.mp3?raw=true`,
  recordStart: `${REPO}/sounds/record_start.mp3?raw=true`,
  recordEnd: `${REPO}/sounds/record_end.mp3?raw=true`
};

const API_BASE = "https://user-auth-worker.15zenderb.workers.dev/api";
const TTS_BASE = "https://googlettsworkaround.15zenderb.workers.dev/";

// Preload images
for (const key of ["menuBackground", "gameBackground", "pauseBackground"]) {
  new Image().src = ASSETS[key];
}
const asteroidImg = new Image();
asteroidImg.src = ASSETS.asteroid;

// ---------- State ----------
const DEFAULT_QUIZ = [
  { question: "a", answer: "one" },
  { question: "b", answer: "two" },
  { question: "c", answer: "three" }
];

function readJSON(key, fallback) {
  try {
    const saved = localStorage.getItem(key);
    return saved ? JSON.parse(saved) : fallback;
  } catch (e) {
    console.error(`Could not read ${key}:`, e);
    return fallback;
  }
}

const validQuestions = list =>
  Array.isArray(list) ? list.filter(q => q && q.question && q.answer) : [];

const savedQuiz = validQuestions(readJSON("quizData", []));
const quizData = savedQuiz.length ? savedQuiz : DEFAULT_QUIZ;

const settings = {
  lives: 3,
  livesEnabled: true,
  questionsPerLevel: 7,
  fallSpeed: 0.5,
  ttsEnabled: false,
  ttsLanguage: localStorage.getItem("ttsLanguage") || "en-US",
  voiceInputLanguage: readJSON("settings", {})?.voiceInputLanguage || "en-US"
};

let score = 0;
let lives = 3;
let level = 1;
let totalCorrect = 0;
let missedAnswers = [];

let canvas = null;
let ctx = null;
let asteroid = null;
let animationId = null;
let lastFrame = null;
let gameStarted = false;
let isPaused = false;

let shuffledQuestions = [];
let shuffledIndex = 0;
let customIndex = 0;

let levelTimers = [];
let ttsTimer = null;
let currentTTS = null;
let gameInputFocusHandler = null;
let endKeyHandler = null;

const userInput = document.getElementById("userInput");

// ---------- Audio ----------
let volume = 1;
const music = new Audio(ASSETS.musicStart);
const ambiance = new Audio(ASSETS.musicGame);
music.loop = true;
ambiance.loop = true;

function playSound(url) {
  const sound = new Audio(url);
  sound.volume = volume;
  sound.play().catch(err => console.warn("Sound blocked or failed:", err));
  return sound;
}

function updateVolume(value) {
  volume = parseFloat(value);
  music.volume = volume;
  ambiance.volume = volume;
  if (currentTTS) currentTTS.volume = volume;
}

function stopTTS() {
  clearTimeout(ttsTimer);
  if (currentTTS) {
    currentTTS.pause();
    currentTTS = null;
  }
}

function speakQuestion(text) {
  stopTTS();
  if (!settings.ttsEnabled) return;
  ttsTimer = setTimeout(() => {
    const lang = { "en-US": "en", "fil-PH": "tl", "es-ES": "es" }[settings.ttsLanguage] || "en";
    currentTTS = playSound(`${TTS_BASE}?text=${encodeURIComponent(text)}&lang=${lang}`);
  }, 500);
}

// Start menu music on the first interaction
document.body.addEventListener("click", () => {
  if (!gameStarted && music.paused) music.play().catch(() => {});
});

// ---------- Backgrounds ----------
for (const [name, key] of [["--menu-bg", "menuBackground"], ["--game-bg", "gameBackground"], ["--pause-bg", "pauseBackground"]]) {
  document.documentElement.style.setProperty(name, `url('${ASSETS[key]}') no-repeat center center/cover`);
}

// ---------- Screens ----------
function showScreen(screenId) {
  closeMobileMenu();
  removeEndScreen();
  stopGame();

  document.querySelectorAll(".screen").forEach(s => (s.style.display = "none"));
  const screen = document.getElementById(screenId);
  if (screen) screen.style.display = "flex";

  const inGame = screenId === "gameScreen";
  const gameCanvas = document.getElementById("asteroidCanvas");
  const micButton = document.getElementById("micButton");

  gameCanvas.style.display = inGame ? "block" : "none";
  userInput.style.display = inGame ? "block" : "none";
  micButton.style.display = inGame && speechSupported() ? "block" : "none";

  if (window.innerWidth <= 768) {
    document.body.style.overflow = inGame ? "hidden" : "";
  }

  if (!inGame) {
    ambiance.pause();
    music.play().catch(() => {});
    return;
  }

  gameStarted = true;
  isPaused = false;
  music.pause();
  ambiance.play().catch(err => console.warn("Ambiance blocked:", err));

  // Keep typing focus on the answer box (desktop)
  gameInputFocusHandler = event => {
    if (event.target !== userInput && event.target !== micButton) {
      event.preventDefault();
      if (window.innerWidth > 768) userInput.focus();
    }
  };
  document.addEventListener("mousedown", gameInputFocusHandler, true);

  if (window.innerWidth > 768) userInput.focus();
  else userInput.blur();

  startAsteroids();
}

// Cancels everything that belongs to the current run
function stopGame() {
  gameStarted = false;
  isPaused = true;
  stopLoop();
  stopTTS();
  levelTimers.forEach(clearTimeout);
  levelTimers = [];
  document.querySelectorAll(".level-up-message, #lifeLostOverlay").forEach(el => el.remove());
  if (recognition && isRecording) recognition.abort();
  if (gameInputFocusHandler) {
    document.removeEventListener("mousedown", gameInputFocusHandler, true);
    gameInputFocusHandler = null;
  }
  if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
}

function pauseGame() {
  closeMobileMenu();
  if (isPaused) return;
  isPaused = true;
  stopLoop();
  stopTTS();
  document.getElementById("gameScreen").style.display = "none";
  document.getElementById("pauseScreen").style.display = "flex";
  playSound(ASSETS.soundPause);
}

function resumeGame() {
  document.getElementById("pauseScreen").style.display = "none";
  document.getElementById("gameScreen").style.display = "flex";
  playSound(ASSETS.soundUnpause);
  isPaused = false;
  if (window.innerWidth > 768) userInput.focus();
  startLoop();
}

function toggleFullscreen() {
  const el = document.documentElement;
  if (!document.fullscreenElement && !document.webkitFullscreenElement) {
    (el.requestFullscreen || el.webkitRequestFullscreen)?.call(el);
  } else {
    (document.exitFullscreen || document.webkitExitFullscreen)?.call(document);
  }
}

function quitGame() {
  // Browsers only allow this for windows opened by a script
  window.close();
}

function toggleMobileMenu() {
  const menu = document.getElementById("mobileMenuOptions");
  menu.style.display = menu.style.display === "flex" ? "none" : "flex";
}

function closeMobileMenu() {
  document.getElementById("mobileMenuOptions").style.display = "";
}

// ---------- Questions ----------
function getNextQuestion() {
  const customBank = validQuestions(readJSON("currentQuestionBank", []));
  if (customBank.length) {
    const q = customBank[customIndex % customBank.length];
    customIndex = (customIndex + 1) % customBank.length;
    return q;
  }

  if (shuffledIndex >= shuffledQuestions.length) {
    shuffledQuestions = [...quizData];
    for (let i = shuffledQuestions.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffledQuestions[i], shuffledQuestions[j]] = [shuffledQuestions[j], shuffledQuestions[i]];
    }
    shuffledIndex = 0;
  }
  return shuffledQuestions[shuffledIndex++];
}

function nextQuestion() {
  asteroid = createAsteroid(getNextQuestion());
  speakQuestion(asteroid.question);
}

// ---------- Game loop ----------
function startAsteroids() {
  canvas = document.getElementById("asteroidCanvas");
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
  ctx = canvas.getContext("2d");

  score = 0;
  totalCorrect = 0;
  level = 1;
  lives = settings.livesEnabled ? settings.lives : Infinity;
  missedAnswers = [];
  customIndex = 0;
  userInput.value = "";
  updateHud();

  nextQuestion();
  startLoop();
}

// Only one animation loop can ever be running
function startLoop() {
  stopLoop();
  animationId = requestAnimationFrame(updateAsteroids);
}

function stopLoop() {
  cancelAnimationFrame(animationId);
  lastFrame = null;
}

function updateHud() {
  document.getElementById("score").innerText = score;
  document.getElementById("lives").innerText = lives === Infinity ? "∞" : lives;
  document.getElementById("level").innerText = level;
}

function createAsteroid(q) {
  const size = window.innerWidth <= 768 ? 200 : 400;
  const padding = 20;
  const room = Math.max(0, canvas.width - size - padding * 2);
  return {
    x: padding + Math.random() * room,
    y: -50,
    size,
    speed: 0.5 * (settings.fallSpeed + (level - 1) * 0.5), // pixels per 1/60 s
    angle: 0,
    rotationSpeed: (Math.random() < 0.5 ? -1 : 1) * 0.01,
    question: String(q.question),
    answer: String(q.answer)
  };
}

function drawAsteroid() {
  const centerX = asteroid.x + asteroid.size / 2;
  const centerY = asteroid.y + asteroid.size / 2;

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.save();
  ctx.translate(centerX, centerY);
  ctx.rotate(asteroid.angle);
  ctx.drawImage(asteroidImg, -asteroid.size / 2, -asteroid.size / 2, asteroid.size, asteroid.size);
  ctx.restore();

  ctx.font = `${asteroid.size < 400 ? 22 : 32}px Courier New`;
  ctx.fillStyle = "white";
  ctx.textAlign = "center";
  ctx.shadowColor = "black";
  ctx.shadowBlur = 4;

  let line = "";
  let y = centerY - 33;
  for (const word of asteroid.question.split(" ")) {
    const test = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(test).width > asteroid.size) {
      ctx.fillText(line, centerX, y);
      line = word;
      y += 32;
    } else {
      line = test;
    }
  }
  ctx.fillText(line, centerX, y);
  ctx.shadowBlur = 0;
}

function updateAsteroids(now) {
  if (isPaused) return;

  // Same speed on 60 Hz and 120 Hz screens
  const frames = lastFrame === null ? 1 : Math.min((now - lastFrame) / (1000 / 60), 3);
  lastFrame = now;

  asteroid.y += asteroid.speed * frames;
  asteroid.angle += asteroid.rotationSpeed * frames;
  drawAsteroid();

  if (asteroid.y + asteroid.size >= canvas.height) {
    loseLife();
    return;
  }
  animationId = requestAnimationFrame(updateAsteroids);
}

function loseLife() {
  playSound(ASSETS.explosion);
  stopTTS();
  lives--;
  missedAnswers.push({ question: asteroid.question, answer: asteroid.answer });
  updateHud();
  isPaused = true;

  showOverlay({ title: "-1 Life", message: `Correct answer was: ${asteroid.answer}` }, () => {
    if (lives <= 0) {
      playSound(ASSETS.win);
      showGameOver();
    } else {
      isPaused = false;
      nextQuestion();
      startLoop();
    }
  });
}

function skipQuestion() {
  closeMobileMenu();
  if (isPaused || !asteroid) return;

  isPaused = true;
  stopLoop();
  stopTTS();
  playSound(ASSETS.incorrect);
  score--;
  updateHud();

  showOverlay({ title: "-1 Point (Skipped)", message: `Correct answer was: ${asteroid.answer}` }, () => {
    isPaused = false;
    nextQuestion();
    startLoop();
  });
}

window.addEventListener("resize", () => {
  if (canvas) {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
  }
});

// ---------- Answers ----------
// Ignores case, extra spaces and end punctuation (voice input often adds a period)
const normalize = text =>
  String(text).toLowerCase().trim().replace(/\s+/g, " ").replace(/[.!?]+$/, "");

userInput.addEventListener("keydown", e => {
  if (e.key !== "Enter" || e.isComposing) return;

  if (isPaused || !asteroid) return;

  const answer = normalize(userInput.value);
  if (!answer) return; // an empty Enter costs nothing

  stopTTS();

  if (answer !== normalize(asteroid.answer)) {
    playSound(ASSETS.incorrect);
    score--;
    updateHud();
    userInput.select();
    return;
  }

  playSound(ASSETS.correct);
  score++;
  totalCorrect++;
  userInput.value = "";

  const levelUp = settings.questionsPerLevel > 0 && totalCorrect % settings.questionsPerLevel === 0;
  if (levelUp) level++;
  updateHud();
  nextQuestion();
  if (levelUp) showLevelUpMessage(level);
});

// Left-align long answers so the text stays readable
userInput.addEventListener("input", () => {
  const measure = document.createElement("canvas").getContext("2d");
  measure.font = window.getComputedStyle(userInput).font;
  const tooLong = measure.measureText(userInput.value).width > userInput.offsetWidth - 20;
  userInput.style.textAlign = tooLong ? "left" : "center";
});

// ---------- Overlays ----------
function showLevelUpMessage(newLevel) {
  const message = document.createElement("div");
  message.className = "level-up-message";
  message.innerText = `LEVEL ${newLevel}`;
  document.body.appendChild(message);

  isPaused = true;
  stopLoop();

  void message.offsetWidth; // restart the CSS transition
  message.classList.add("show");

  levelTimers = [
    setTimeout(() => message.classList.remove("show"), 1500),
    setTimeout(() => {
      message.remove();
      isPaused = false;
      startLoop();
    }, 2000)
  ];
}

function showOverlay({ title, message, titleColor = "red" }, callback) {
  userInput.value = "";

  const overlay = document.createElement("div");
  overlay.id = "lifeLostOverlay";
  overlay.style.cssText =
    "position:fixed;inset:0;background:rgba(0,0,0,0.8);color:white;font-family:'Courier New',monospace;" +
    "font-size:24px;display:flex;flex-direction:column;justify-content:center;align-items:center;" +
    "text-align:center;padding:20px;box-sizing:border-box;z-index:9999;";

  const titleText = document.createElement("div");
  titleText.textContent = title;
  titleText.style.cssText = `color:${titleColor};font-size:32px;margin-bottom:20px;`;

  const messageText = document.createElement("div");
  messageText.textContent = message;
  overlay.append(titleText, messageText);
  document.body.appendChild(overlay);

  const openedAt = Date.now();
  const cleanup = () => {
    document.removeEventListener("keydown", onKey);
    overlay.removeEventListener("click", proceed);
  };
  function proceed() {
    cleanup();
    if (!overlay.isConnected) return;
    overlay.remove();
    callback();
  }
  function onKey(e) {
    if (!overlay.isConnected) return cleanup();
    // Short delay so a held or repeated Enter does not skip the message
    if ((e.key === "Enter" || e.key === "Escape") && !e.repeat && Date.now() - openedAt > 300) {
      e.preventDefault();
      proceed();
    }
  }

  document.addEventListener("keydown", onKey);
  overlay.addEventListener("click", proceed);
}

function removeEndScreen() {
  document.getElementById("endGameScreen")?.remove();
  if (endKeyHandler) {
    document.removeEventListener("keydown", endKeyHandler);
    endKeyHandler = null;
  }
}

function showGameOver() {
  stopGame();
  document.getElementById("gameScreen").style.display = "none";
  userInput.blur();

  const overlay = document.createElement("div");
  overlay.id = "endGameScreen";
  overlay.className = "screen end-game";
  overlay.style.cssText =
    "top:0;left:0;display:flex;justify-content:flex-start;padding:20px;overflow-y:auto;";

  const add = (tag, text, css, className = "") => {
    const el = document.createElement(tag);
    el.textContent = text;
    el.style.cssText = css;
    el.className = className;
    overlay.appendChild(el);
    return el;
  };

  add("div", `Game Over! Final Score: ${score}`, "font-size:max(24px,4vw);margin:40px 0 20px;");
  const button = "color:white;text-align:center;flex-shrink:0;";
  add("button", "Main Menu", button, "menu-option").onclick = () => showScreen("menuScreen");
  add("button", "Retry", button, "menu-option").onclick = () => showScreen("gameScreen");

  const mono = "font-family:'Courier New',monospace;";
  add("div", "Incorrect Answers:", `${mono}font-size:24px;margin-top:30px;`);
  missedAnswers.forEach((item, i) =>
    add("div", `${i + 1}. ${item.question} → ${item.answer}`, `${mono}color:red;font-size:20px;margin:5px;`)
  );

  document.body.appendChild(overlay);

  endKeyHandler = e => {
    if (e.repeat) return;
    // Enter on a focused button already clicks that button
    if (e.key === "Enter" && e.target.tagName !== "BUTTON") {
      e.preventDefault();
      showScreen("gameScreen");
    } else if (e.key === "Escape") {
      showScreen("menuScreen");
    }
  };
  // Wait a tick so the key that closed the last popup is not reused
  setTimeout(() => {
    if (overlay.isConnected) document.addEventListener("keydown", endKeyHandler);
  }, 0);
}

// ---------- Settings ----------
function adjustedFallSpeed(sliderValue) {
  const min = 0.15;
  const max = 20;
  settings.fallSpeed = min * Math.pow(max / min, Math.pow(sliderValue / 100, 2));
}

function changeSetting(key, delta) {
  if (key === "lives" && !settings.livesEnabled) return;
  settings[key] = Math.max(1, Math.min(10, settings[key] + delta));
  document.getElementById(`${key}Setting`).innerText = settings[key];
}

function toggleSetting(key) {
  settings[key] = !settings[key];
  document.getElementById(`${key}Setting`).innerText = settings[key] ? "Yes" : "No";

  if (key === "livesEnabled") {
    document.getElementById("livesSetting").innerText = settings.livesEnabled ? settings.lives : "∞";
    document.getElementById("livesMinus").disabled = !settings.livesEnabled;
    document.getElementById("livesPlus").disabled = !settings.livesEnabled;
  }
}

function updateTTSLanguage(lang) {
  settings.ttsLanguage = lang;
  localStorage.setItem("ttsLanguage", lang);
}

function updateVoiceInputLanguage(lang) {
  settings.voiceInputLanguage = lang;
  localStorage.setItem("settings", JSON.stringify(settings));
  if (recognition) {
    if (isRecording) recognition.abort();
    recognition.lang = lang;
  }
}

// ---------- Voice input ----------
let recognition = null;
let isRecording = false;
let silenceTimer = null;

function speechSupported() {
  return "SpeechRecognition" in window || "webkitSpeechRecognition" in window;
}

// Called once on page load
function initMic() {
  const micButton = document.getElementById("micButton");
  if (!speechSupported()) {
    micButton.style.display = "none";
    return;
  }

  const playMicSound = !/Android/i.test(navigator.userAgent);
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  recognition = new SpeechRecognition();
  recognition.continuous = false;
  recognition.interimResults = false;
  recognition.lang = settings.voiceInputLanguage;

  recognition.onstart = () => {
    isRecording = true;
    micButton.classList.add("glow");
    if (playMicSound) playSound(ASSETS.recordStart);
    silenceTimer = setTimeout(() => recognition.abort(), 4000);
  };
  recognition.onspeechstart = () => clearTimeout(silenceTimer);
  recognition.onresult = event => {
    const transcript = event.results[0][0].transcript.trim();
    if (!transcript) return;
    userInput.value = transcript;
    setTimeout(() => userInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" })), 100);
  };
  recognition.onerror = event => console.warn("Speech error:", event.error);
  recognition.onend = () => { // also runs after an error
    isRecording = false;
    clearTimeout(silenceTimer);
    micButton.classList.remove("glow");
    if (playMicSound) playSound(ASSETS.recordEnd);
  };

  micButton.addEventListener("click", () => {
    if (isRecording || isPaused) return;
    stopTTS();
    try {
      recognition.start();
    } catch (err) {
      console.error("Could not start mic:", err);
    }
  });
}

// ---------- Accounts ----------
function showAuthMessage(message) {
  document.getElementById("authMessage").innerText = message;
}

function setBankMessage(message) {
  document.getElementById("bankMessage").innerText = message;
}

function getCredentials() {
  return {
    username: document.getElementById("username").value.trim(),
    password: document.getElementById("password").value
  };
}

function showUserOptions(username) {
  document.getElementById("loginForm").style.display = "none";
  document.getElementById("userOptions").style.display = "flex";
  document.getElementById("welcomeUser").innerText = `Logged in as ${username}`;
}

async function postAuth(path, body) {
  return fetch(`${API_BASE}/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
}

async function login() {
  const credentials = getCredentials();
  if (!credentials.username || !credentials.password) {
    return showAuthMessage("Enter a username and password.");
  }
  try {
    const res = await postAuth("login", credentials);
    const data = await res.json();
    if (!data.token) return showAuthMessage("Login failed.");

    localStorage.setItem("token", data.token);
    localStorage.setItem("username", credentials.username);
    document.getElementById("password").value = "";
    showAuthMessage("");
    showUserOptions(credentials.username);
    loadQuestionBanks();
  } catch (e) {
    showAuthMessage("Login failed.");
  }
}

async function register() {
  const credentials = getCredentials();
  if (!credentials.username || !credentials.password) {
    return showAuthMessage("Enter a username and password.");
  }
  try {
    const res = await postAuth("register", credentials);
    showAuthMessage(res.ok ? "Registration successful. You can now log in." : await res.text());
  } catch (e) {
    showAuthMessage("Registration failed.");
  }
}

function logout() {
  localStorage.removeItem("token");
  localStorage.removeItem("username");
  localStorage.removeItem("cachedBanks");
  window.questionBanks = [];
  document.getElementById("bankList").innerHTML = "";
  document.getElementById("bankEditor").value = "";
  document.getElementById("bankNameInput").value = "";
  document.getElementById("userOptions").style.display = "none";
  document.getElementById("loginForm").style.display = "flex";
  showAuthMessage("Logged out.");
}

// ---------- Question banks ----------
window.questionBanks = [];

// One "question,answer" per line. Wrap a field in "quotes" if it contains a comma.
function parseLine(line) {
  const quoted = line.match(/^\s*("(?:[^"]|"")*"|[^,]*),\s*("(?:[^"]|"")*"|[^,]*)\s*$/);
  let parts;
  if (quoted) {
    parts = [quoted[1], quoted[2]];
  } else {
    const comma = line.lastIndexOf(","); // extra commas stay in the question
    if (comma < 0) return null;
    parts = [line.slice(0, comma), line.slice(comma + 1)];
  }
  const [question, answer] = parts.map(p => {
    const t = p.trim();
    return /^".*"$/.test(t) ? t.slice(1, -1).replace(/""/g, '"') : t;
  });
  return question && answer ? { question, answer } : null;
}

const csvToQuestions = csv => csv.split("\n").map(parseLine).filter(Boolean);

const csvField = value => {
  const text = String(value ?? "");
  return /[",]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

// The server may return [question, answer] pairs or {question, answer} objects
const csvFromQuestions = questions =>
  questions
    .map(q => (Array.isArray(q) ? q : [q.question, q.answer]).map(csvField).join(","))
    .join("\n");

async function loadQuestionBanks(selectName) {
  const token = localStorage.getItem("token");
  if (!token) return;

  try {
    const res = await fetch(`${API_BASE}/questions`, { headers: { Authorization: token } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const banks = await res.json();
    window.questionBanks = banks;
    localStorage.setItem("cachedBanks", JSON.stringify(banks));

    const list = document.getElementById("bankList");
    list.innerHTML = "";
    banks.forEach(bank => list.add(new Option(bank.name, bank.name)));

    if (banks.length) {
      list.value = banks.some(b => b.name === selectName) ? selectName : banks[0].name;
      loadSelectedBank();
    }
  } catch (err) {
    console.warn("Could not load question banks:", err);
    setBankMessage("⚠️ Failed to load banks. Try logging in again.");
  }
}

function loadSelectedBank() {
  const name = document.getElementById("bankList").value;
  const bank = window.questionBanks.find(b => b.name === name);
  if (!bank) return;
  document.getElementById("bankNameInput").value = bank.name;
  document.getElementById("bankEditor").value = csvFromQuestions(bank.questions);
}

async function saveCurrentBank() {
  const token = localStorage.getItem("token"); // read now, not at page load
  const name = document.getElementById("bankNameInput").value.trim();
  const questions = csvToQuestions(document.getElementById("bankEditor").value)
    .map(q => [q.question, q.answer]);

  if (!token) return setBankMessage("⚠️ Please log in first.");
  if (!name || !questions.length) return setBankMessage("⚠️ Please enter a bank name and questions.");

  try {
    const res = await fetch(`${API_BASE}/questions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: token },
      body: JSON.stringify({ name, questions })
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    setBankMessage("✅ Bank saved.");
    await loadQuestionBanks(name);
  } catch (err) {
    console.warn("Could not save bank:", err);
    setBankMessage("⚠️ Save failed.");
  }
}

function showQuestionBankScreen() {
  showScreen("questionBankScreen");
  setBankMessage("");
  loadQuestionBanks();
}

function loadBankForGame() {
  const name = document.getElementById("bankNameInput").value.trim();
  const questions = csvToQuestions(document.getElementById("bankEditor").value);
  if (!name || !questions.length) {
    return setBankMessage("⚠️ Please enter a bank name and at least one question,answer line.");
  }
  localStorage.setItem("currentQuestionBank", JSON.stringify(questions));
  customIndex = 0;
  setBankMessage(`✅ Loaded "${name}" into game (${questions.length} questions).`);
}

// ---------- Page load ----------
window.addEventListener("DOMContentLoaded", () => {
  const token = localStorage.getItem("token");
  const username = localStorage.getItem("username");
  if (token && username) showUserOptions(username);

  initMic();
  document.getElementById("ttsLanguageSelector").value = settings.ttsLanguage;
  document.getElementById("voiceInputLanguageSelector").value = settings.voiceInputLanguage;
});
