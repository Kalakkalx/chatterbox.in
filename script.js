import { initializeApp } from "https://www.gstatic.com/firebasejs/12.4.0/firebase-app.js";
import {
  getDatabase,
  ref,
  push,
  onChildAdded,
  onDisconnect,
  set,
  update,
  onValue,
  remove,
  get,
  onChildRemoved,
  onChildChanged
} from "https://www.gstatic.com/firebasejs/12.4.0/firebase-database.js";

// ----------------- Expiry Timers -----------------
const EXPIRY_MEDIA_MS = 3 * 60 * 1000;         // 3 minutes (images, voice notes, videos)
const EXPIRY_GHOST_MS = 30 * 1000;             // 30 seconds (ghost messages)
const EXPIRY_MESSAGE_MS = 48 * 60 * 60 * 1000; // 48 hours (all messages)
const MAX_ROOM_MESSAGES = 100;

// ----------------- Firebase Config -----------------
const firebaseConfig = {
  apiKey: "AIzaSyBCJI2YgCLUyI0U9ufRfCujRjDDTeP-lNY",
  authDomain: "kalakkal1-d6e19.firebaseapp.com",
  databaseURL: "https://kalakkal1-d6e19-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "kalakkal1-d6e19",
  storageBucket: "kalakkal1-d6e19.appspot.com",
  messagingSenderId: "979373423767",
  appId: "1:979373423767:web:52485a1a022670f2b6fdd2",
};

const app = initializeApp(firebaseConfig);
const database = getDatabase(app);

// ----------------- Helpers -----------------
let currentRoom = "General";
const presenceRef = ref(database, "presence");
let messagesRef = ref(database, "messages");
let typingRef = ref(database, "typing");

const getMessagePath = (key) =>
  currentRoom === "General" ? `messages/${key}` : `rooms/${currentRoom}/messages/${key}`;

const getTypingPath = (safeUser) =>
  currentRoom === "General" ? `typing/${safeUser}` : `rooms/${currentRoom}/typing/${safeUser}`;

const sanitizeKey = (str) =>
  String(str || "anon").replace(/[.#$\[\]/]/g, "_").slice(0, 40);

const getSenderColor = (name) => {
  const palette = ["#53bdeb", "#e9967a", "#a78bfa", "#34d399", "#fbbf24", "#f472b6", "#38bdf8", "#2dd4bf"];
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = name.charCodeAt(i) + ((hash << 5) - hash);
  return palette[Math.abs(hash) % palette.length];
};

const formatCountdown = (ms) => {
  const sec = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
};

const computeExpiresAt = (data) => {
  if (typeof data.expiresAt === "number") return data.expiresAt;
  const base = data.timestamp || Date.now();
  if (data.ghost) return base + EXPIRY_GHOST_MS;
  if (data.type === "image" || data.type === "audio" || data.type === "video") return base + EXPIRY_MEDIA_MS;
  return base + EXPIRY_MESSAGE_MS;
};

const hasPuter = () => typeof window.puter !== "undefined" && window.puter?.auth;

// ----------------- DOM Elements -----------------
const chatBox = document.getElementById("chatBox");
const input = document.getElementById("messageInput");
const actionBtn = document.getElementById("actionBtn");
const micIcon = document.getElementById("micIcon");
const sendIcon = document.getElementById("sendIcon");
const ghostBtn = document.getElementById("ghostBtn");
const usernameModal = document.getElementById("usernameModal");
const usernameInput = document.getElementById("usernameInput");
const setNameBtn = document.getElementById("setNameBtn");
const typingIndicator = document.getElementById("typingIndicator");
const typingText = document.getElementById("typingText");
const onlineCount = document.getElementById("onlineCount");
const adminPanel = document.getElementById("adminPanel");
const announcementInput = document.getElementById("announcementInput");
const announceBtn = document.getElementById("announceBtn");
const clearChatBtn = document.getElementById("clearChatBtn");
const clearAIBtn = document.getElementById("clearAIBtn");
const closeAdminBtn = document.getElementById("closeAdminBtn");
const adminPanelBtn = document.getElementById("adminPanelBtn");
const imageUploadInput = document.getElementById("imageUploadInput");
const uploadImageBtn = document.getElementById("uploadImageBtn");
const muteSoundBtn = document.getElementById("muteSoundBtn");
const scrollToBottomBtn = document.getElementById("scrollToBottomBtn");
const emojiBtn = document.getElementById("emojiBtn");
const emojiPicker = document.getElementById("emojiPicker");
const replyPreview = document.getElementById("replyPreview");
const replyPreviewText = document.getElementById("replyPreviewText");
const cancelReplyBtn = document.getElementById("cancelReplyBtn");
const exportChatBtn = document.getElementById("exportChatBtn");
const puterAuthBtn = document.getElementById("puterAuthBtn");
const roomSelect = document.getElementById("roomSelect");
const searchInput = document.getElementById("searchInput");
const toggleSearchBtn = document.getElementById("toggleSearchBtn");
const searchBarWrap = document.getElementById("searchBarWrap");
const closeSearchBtn = document.getElementById("closeSearchBtn");
const recordingOverlay = document.getElementById("recordingOverlay");
const recordingTimer = document.getElementById("recordingTimer");
const stopRecordBtn = document.getElementById("stopRecordBtn");
const moreMenuBtn = document.getElementById("moreMenuBtn");
const moreMenu = document.getElementById("moreMenu");
const msgActionSheet = document.getElementById("msgActionSheet");
const sheetReactions = document.getElementById("sheetReactions");
const sheetButtons = document.getElementById("sheetButtons");

// ----------------- State -----------------
let username = null;
let safeUsername = null;
let isAdmin = false;
let onlineUsersBefore = 0;
let isMuted = false;
let isGhostMode = false;
let replyTarget = null;

const trackedMessages = new Map();
const joinSound = new Audio("https://actions.google.com/sounds/v1/cartoon/wood_plank_flicks.ogg");
const adminDing = new Audio("https://actions.google.com/sounds/v1/alarms/beep_short.ogg");

// ----------------- Theme & Dropdown -----------------
const savedTheme = localStorage.getItem("kk_theme");
if (savedTheme) document.body.setAttribute("data-theme", savedTheme);

moreMenuBtn?.addEventListener("click", (e) => {
  e.stopPropagation();
  moreMenu.style.display = moreMenu.style.display === "block" ? "none" : "block";
});

document.getElementById("toggleThemeBtn")?.addEventListener("click", () => {
  const next = document.body.getAttribute("data-theme") === "dark" ? "light" : "dark";
  document.body.setAttribute("data-theme", next);
  localStorage.setItem("kk_theme", next);
  moreMenu.style.display = "none";
});

muteSoundBtn?.addEventListener("click", () => {
  isMuted = !isMuted;
  muteSoundBtn.textContent = isMuted ? "🔇 Sound: Off" : "🔊 Sound: On";
  moreMenu.style.display = "none";
});

const syncPuterLabel = () => {
  if (!puterAuthBtn) return;
  puterAuthBtn.textContent = hasPuter() && puter.auth.isSignedIn() ? "🧠 Puter AI: Connected" : "🧠 Connect Puter AI";
};
window.addEventListener("load", syncPuterLabel);

puterAuthBtn?.addEventListener("click", async () => {
  moreMenu.style.display = "none";
  if (!hasPuter()) return alert("Puter AI is still loading.");
  if (puter.auth.isSignedIn()) {
    puter.auth.signOut();
    syncPuterLabel();
  } else {
    try {
      await puter.auth.signIn();
      syncPuterLabel();
    } catch {}
  }
});

// ----------------- Global Expiration Sweep (Every 1s) -----------------
setInterval(() => {
  const now = Date.now();
  for (const [key, info] of trackedMessages.entries()) {
    const remaining = info.expiresAt - now;
    if (remaining <= 0) {
      trackedMessages.delete(key);
      remove(ref(database, info.path)).catch(() => {});
      document.getElementById(`msg-${key}`)?.remove();
    } else if (info.badgeEl) {
      info.badgeEl.textContent = info.isGhost
        ? `👻 ${formatCountdown(remaining)}`
        : `⏱ ${formatCountdown(remaining)}`;
      info.badgeEl.classList.toggle("urgent", remaining <= 15000);
    }
  }
}, 1000);

// ----------------- Smart Mic / Send Toggle -----------------
function updateFabIcon() {
  const hasText = input.value.trim().length > 0;
  micIcon.style.display = hasText ? "none" : "block";
  sendIcon.style.display = hasText ? "block" : "none";
  actionBtn.setAttribute("aria-label", hasText ? "Send message" : "Voice note");
}

ghostBtn?.addEventListener("click", () => {
  isGhostMode = !isGhostMode;
  ghostBtn.classList.toggle("active", isGhostMode);
  input.placeholder = isGhostMode ? "Ghost message (30s)..." : "Message";
});

// ----------------- Join Chat -----------------
function joinChat() {
  const name = usernameInput.value.trim();
  if (!name) return alert("Enter a display name.");

  if (name === "MASTER") {
    isAdmin = true;
    username = "ADMIN";
    adminPanelBtn.style.display = "grid";
  } else {
    username = name;
  }

  safeUsername = sanitizeKey(username);
  usernameModal.style.display = "none";

  if ("Notification" in window && Notification.permission === "default") {
    Notification.requestPermission().catch(() => {});
  }

  const userStatusRef = ref(database, `presence/${safeUsername}`);
  set(userStatusRef, { name: username, onlineAt: Date.now() });
  onDisconnect(userStatusRef).remove();

  const now = Date.now();
  push(messagesRef, {
    type: "system",
    text: `${username} joined`,
    timestamp: now,
    expiresAt: now + EXPIRY_MESSAGE_MS
  });

  input?.focus();
}

setNameBtn?.addEventListener("click", joinChat);
usernameInput?.addEventListener("keydown", (e) => { if (e.key === "Enter") joinChat(); });

// ----------------- Typing -----------------
let typingTimeout;
input?.addEventListener("input", () => {
  updateFabIcon();
  if (!safeUsername) return;
  const uRef = ref(database, getTypingPath(safeUsername));
  set(uRef, username);
  onDisconnect(uRef).remove();
  clearTimeout(typingTimeout);
  typingTimeout = setTimeout(() => remove(uRef).catch(() => {}), 1500);
});

// ----------------- Online Counter -----------------
onValue(presenceRef, (snapshot) => {
  const users = snapshot.val() || {};
  const count = Object.keys(users).length;
  onlineCount.textContent = `${count} online`;
  if (count > onlineUsersBefore && onlineUsersBefore !== 0 && !isMuted) {
    joinSound.play().catch(() => {});
  }
  onlineUsersBefore = count;
});

// ----------------- Scroll & Emoji -----------------
chatBox?.addEventListener("scroll", () => {
  const dist = chatBox.scrollHeight - chatBox.scrollTop - chatBox.clientHeight;
  scrollToBottomBtn.style.display = dist > 180 ? "flex" : "none";
});
scrollToBottomBtn?.addEventListener("click", () => { chatBox.scrollTop = chatBox.scrollHeight; });

const commonEmojis = ["😀", "😂", "🥰", "😎", "🤔", "😢", "😡", "👍", "👎", "🙏", "🔥", "✨", "🎉", "❤️", "💯", "👀", "🙌", "✅"];
commonEmojis.forEach((em) => {
  const span = document.createElement("span");
  span.className = "emoji-item";
  span.textContent = em;
  span.addEventListener("click", () => {
    input.value += em;
    updateFabIcon();
    input.focus();
    emojiPicker.style.display = "none";
  });
  emojiPicker.appendChild(span);
});

emojiBtn?.addEventListener("click", (e) => {
  e.stopPropagation();
  emojiPicker.style.display = emojiPicker.style.display === "grid" ? "none" : "grid";
});

document.addEventListener("click", (e) => {
  if (emojiPicker?.style.display === "grid" && !emojiPicker.contains(e.target) && !emojiBtn.contains(e.target)) {
    emojiPicker.style.display = "none";
  }
  if (moreMenu?.style.display === "block" && !moreMenu.contains(e.target) && !moreMenuBtn.contains(e.target)) {
    moreMenu.style.display = "none";
  }
  if (msgActionSheet?.style.display === "block" && !msgActionSheet.contains(e.target) && !e.target.closest(".msg-bubble")) {
    msgActionSheet.style.display = "none";
  }
});

// ----------------- Room Switch & Search -----------------
roomSelect?.addEventListener("change", (e) => {
  if (safeUsername) remove(ref(database, getTypingPath(safeUsername))).catch(() => {});
  currentRoom = e.target.value;
  messagesRef = currentRoom === "General" ? ref(database, "messages") : ref(database, `rooms/${currentRoom}/messages`);
  typingRef = currentRoom === "General" ? ref(database, "typing") : ref(database, `rooms/${currentRoom}/typing`);
  chatBox.innerHTML = "";
  trackedMessages.clear();
  initChatListeners();
});

toggleSearchBtn?.addEventListener("click", () => {
  const open = searchBarWrap.style.display === "flex";
  searchBarWrap.style.display = open ? "none" : "flex";
  if (!open) searchInput.focus();
  else { searchInput.value = ""; filterMessages(""); }
});

closeSearchBtn?.addEventListener("click", () => {
  searchBarWrap.style.display = "none";
  searchInput.value = "";
  filterMessages("");
});

function filterMessages(term) {
  const q = term.trim().toLowerCase();
  document.querySelectorAll("#chatBox .msg").forEach((m) => {
    m.style.display = !q || m.textContent.toLowerCase().includes(q) ? "flex" : "none";
  });
}
searchInput?.addEventListener("input", (e) => filterMessages(e.target.value));

// ----------------- Voice Recording (3 min expiry) -----------------
let mediaRecorder = null;
let audioChunks = [];
let isRecording = false;
let recordTimerInterval = null;

async function toggleRecording() {
  if (!username) return alert("Enter your name first.");
  if (!isRecording) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaRecorder = new MediaRecorder(stream);
      audioChunks = [];
      mediaRecorder.start();
      isRecording = true;
      actionBtn.classList.add("recording");

      let sec = 0;
      recordingOverlay.style.display = "flex";
      recordingTimer.textContent = "00:00";
      recordTimerInterval = setInterval(() => {
        sec++;
        recordingTimer.textContent = `${String(Math.floor(sec / 60)).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")}`;
      }, 1000);

      mediaRecorder.addEventListener("dataavailable", (e) => { if (e.data.size > 0) audioChunks.push(e.data); });
      mediaRecorder.addEventListener("stop", () => {
        const blob = new Blob(audioChunks, { type: "audio/webm" });
        const reader = new FileReader();
        reader.onloadend = () => {
          const now = Date.now();
          push(messagesRef, {
            type: "audio",
            src: reader.result,
            sender: username,
            admin: isAdmin,
            timestamp: now,
            expiresAt: now + EXPIRY_MEDIA_MS
          });
        };
        reader.readAsDataURL(blob);
        audioChunks = [];
      });
    } catch {
      alert("Microphone permission is required for voice notes.");
    }
  } else {
    stopRecording();
  }
}

function stopRecording() {
  if (!isRecording) return;
  mediaRecorder?.stop();
  isRecording = false;
  actionBtn.classList.remove("recording");
  clearInterval(recordTimerInterval);
  recordingOverlay.style.display = "none";
  mediaRecorder?.stream.getTracks().forEach((t) => t.stop());
}

stopRecordBtn?.addEventListener("click", stopRecording);

actionBtn?.addEventListener("click", () => {
  if (input.value.trim().length > 0 && !isRecording) sendMessage();
  else toggleRecording();
});

// ----------------- File / Image Upload -----------------
uploadImageBtn?.addEventListener("click", () => {
  if (!username) return alert("Enter your name first.");
  imageUploadInput.click();
});

imageUploadInput?.addEventListener("change", (e) => {
  const file = e.target.files[0];
  if (!file) return;
  if (file.size > 10 * 1024 * 1024) {
    alert("File too large (max 10 MB).");
    imageUploadInput.value = "";
    return;
  }

  const reader = new FileReader();
  reader.onloadend = () => {
    let type = "file";
    if (file.type.startsWith("image/")) type = "image";
    else if (file.type.startsWith("video/")) type = "video";

    const now = Date.now();
    const ttl = type === "image" || type === "video" ? EXPIRY_MEDIA_MS : EXPIRY_MESSAGE_MS;

    push(messagesRef, {
      type,
      src: reader.result,
      fileName: file.name,
      sender: username,
      admin: isAdmin,
      timestamp: now,
      expiresAt: now + ttl
    });
  };
  reader.readAsDataURL(file);
  imageUploadInput.value = "";
});

// ----------------- Send Message -----------------
async function pruneCurrentRoom() {
  try {
    const snap = await get(messagesRef);
    if (!snap.exists()) return;
    const entries = Object.entries(snap.val()).sort((a, b) => (a[1].timestamp || 0) - (b[1].timestamp || 0));
    if (entries.length > MAX_ROOM_MESSAGES) {
      entries.slice(0, entries.length - MAX_ROOM_MESSAGES).forEach(([k]) =>
        remove(ref(database, getMessagePath(k))).catch(() => {})
      );
    }
  } catch {}
}

async function sendMessage() {
  if (!username) return;
  const msg = input.value.trim();
  if (!msg) return;

  if (isAdmin && msg === "/clear") {
    remove(messagesRef);
    chatBox.innerHTML = "";
    trackedMessages.clear();
    input.value = "";
    updateFabIcon();
    return;
  }

  if (msg.toLowerCase().startsWith("@ai")) {
    if (!hasPuter()) return alert("Puter AI unavailable.");
    if (!puter.auth.isSignedIn()) {
      try { await puter.auth.signIn(); syncPuterLabel(); }
      catch { return alert("Connect Puter AI to use @ai."); }
    }
  }

  const now = Date.now();
  push(messagesRef, {
    type: "text",
    text: msg,
    sender: username,
    admin: isAdmin,
    replyTo: replyTarget,
    ghost: isGhostMode,
    timestamp: now,
    expiresAt: now + (isGhostMode ? EXPIRY_GHOST_MS : EXPIRY_MESSAGE_MS)
  });

  input.value = "";
  updateFabIcon();
  remove(ref(database, getTypingPath(safeUsername))).catch(() => {});

  replyTarget = null;
  replyPreview.style.display = "none";

  if (isAdmin && !isMuted) adminDing.play().catch(() => {});
  pruneCurrentRoom();

  if (msg.toLowerCase().startsWith("@ai")) {
    const aiQuery = msg.substring(3).trim();
    if (!aiQuery) return;
    const imgMatch = aiQuery.match(/(?:create|generate|make|draw|show).*(?:image|picture|photo|drawing)\s+(?:of\s+)?(.*)/i);
    const drawMatch = aiQuery.match(/draw\s+(?:a|an|the|some)\s+(.*)/i);
    const pollMatch = aiQuery.match(/(?:ask|create|make).*(?:question|poll)\s+(?:about\s+)?(.*)/i);

    if (imgMatch?.[1]) getAIImageResponse(imgMatch[1].trim());
    else if (drawMatch?.[1]) getAIImageResponse(drawMatch[1].trim());
    else if (pollMatch?.[1]) getAIPollResponse(pollMatch[1].trim());
    else getAIResponse(aiQuery);
  }
}

async function getAIImageResponse(prompt) {
  const aiRef = ref(database, getTypingPath("AI_Friend"));
  try {
    set(aiRef, "AI Friend");
    const el = await puter.ai.txt2img(prompt);
    const now = Date.now();
    push(messagesRef, { type: "image", src: el.src, sender: "AI Friend", admin: false, timestamp: now, expiresAt: now + EXPIRY_MEDIA_MS });
  } catch {} finally { remove(aiRef).catch(() => {}); }
}

async function getAIPollResponse(topic) {
  const aiRef = ref(database, getTypingPath("AI_Friend"));
  try {
    set(aiRef, "AI Friend");
    const prompt = `Create a multiple choice question about ${topic}. Return ONLY valid JSON: {"question":"?","options":["A","B","C","D"],"answerIndex":0}`;
    const res = await puter.ai.chat(prompt, { response_format: { type: "json_object" } });
    let content = typeof res === "string" ? res : (res?.message?.content || "{}");
    if (Array.isArray(content)) content = content[0]?.text || "{}";
    const pollData = JSON.parse(content.replace(/```json|```/g, "").trim());
    const now = Date.now();
    push(messagesRef, { type: "poll", poll: pollData, sender: "AI Friend", admin: false, timestamp: now, expiresAt: now + EXPIRY_MESSAGE_MS });
  } catch {} finally { remove(aiRef).catch(() => {}); }
}

async function getAIResponse(userMsg) {
  const aiRef = ref(database, getTypingPath("AI_Friend"));
  try {
    set(aiRef, "AI Friend");
    const res = await puter.ai.chat(`Reply casually like a group chat friend in under 30 words. Message: "${userMsg}"`);
    let text = typeof res === "string" ? res : (res?.message?.content || "...");
    if (Array.isArray(text)) text = text[0]?.text || "...";
    const now = Date.now();
    push(messagesRef, { type: "text", text, sender: "AI Friend", admin: false, timestamp: now, expiresAt: now + EXPIRY_MESSAGE_MS });
  } catch {} finally { remove(aiRef).catch(() => {}); }
}

input?.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    sendMessage();
  }
});

cancelReplyBtn?.addEventListener("click", () => {
  replyTarget = null;
  replyPreview.style.display = "none";
});

// ----------------- Safe Text Formatter -----------------
function formatMessageText(text) {
  if (!text) return "";
  const escaped = String(text)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");

  return escaped
    .replace(/```([\s\S]*?)```/g, '<pre class="code-block"><code>$1</code></pre>')
    .replace(/\*(.*?)\*/g, "<strong>$1</strong>")
    .replace(/_(.*?)_/g, "<em>$1</em>")
    .replace(/~(.*?)~/g, "<del>$1</del>")
    .replace(/(https?:\/\/[^\s<"&']+)/g, '<a href="$1" target="_blank" rel="noopener noreferrer" class="chat-link">$1</a>')
    .replace(/@(\w+)/g, '<span class="tagged">@$1</span>');
}

// ----------------- Floating Message Action Sheet -----------------
function openActionSheet(key, data, row) {
  const path = getMessagePath(key);
  const isSelf = data.sender === username;

  sheetReactions.innerHTML = "";
  ["👍", "❤️", "😂", "😮", "😢", "🙏"].forEach((em) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = em;
    btn.addEventListener("click", () => {
      if (safeUsername) set(ref(database, `${path}/reactions/${em}/${safeUsername}`), true);
      msgActionSheet.style.display = "none";
    });
    sheetReactions.appendChild(btn);
  });

  sheetButtons.innerHTML = "";
  const addAction = (label, onClick, cls = "") => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    if (cls) b.className = cls;
    b.addEventListener("click", () => {
      msgActionSheet.style.display = "none";
      onClick();
    });
    sheetButtons.appendChild(b);
  };

  addAction("Reply", () => {
    replyTarget = { sender: data.sender, text: row.dataset.rawText || data.text || `[${data.type}]` };
    replyPreviewText.textContent = `${data.sender}: ${replyTarget.text}`;
    replyPreview.style.display = "flex";
    input.focus();
  });

  if (data.type === "text" || data.type === "poll") {
    addAction("Copy", () => navigator.clipboard.writeText(row.dataset.rawText || data.text || data.poll?.question || ""));
  }

  if (data.type === "text") {
    addAction("Read Aloud", async () => {
      if (!hasPuter()) return;
      try {
        if (!puter.auth.isSignedIn()) { await puter.auth.signIn(); syncPuterLabel(); }
        const audio = await puter.ai.txt2speech(row.dataset.rawText || data.text);
        audio.play();
      } catch { alert("Connect Puter AI to use Read Aloud."); }
    });
  }

  if (data.type === "text" && isSelf && Date.now() - (data.timestamp || 0) <= 60000) {
    addAction("Edit", () => {
      const curr = row.dataset.rawText || data.text;
      const next = prompt("Edit message:", curr);
      if (next && next.trim() && next.trim() !== curr) {
        update(ref(database, path), { text: next.trim(), edited: true });
      }
    });
  }

  if (isAdmin || isSelf) {
    addAction("Delete", () => {
      if (confirm("Delete this message?")) remove(ref(database, path));
    }, "danger");
  }

  msgActionSheet.style.display = "block";
}

// ----------------- Reactions UI -----------------
function updateReactionsUI(bubble, reactions, msgKey) {
  let displayDiv = bubble.querySelector(".reactions-display");
  if (!reactions || Object.keys(reactions).length === 0) {
    displayDiv?.remove();
    return;
  }
  if (!displayDiv) {
    displayDiv = document.createElement("div");
    displayDiv.className = "reactions-display";
    bubble.appendChild(displayDiv);
  }
  displayDiv.innerHTML = "";
  for (const [emoji, users] of Object.entries(reactions)) {
    const names = Object.keys(users || {});
    if (!names.length) continue;
    const badge = document.createElement("span");
    badge.className = "reaction-badge";
    badge.textContent = `${emoji} ${names.length}`;
    badge.addEventListener("click", (e) => {
      e.stopPropagation();
      if (!safeUsername) return;
      const rRef = ref(database, `${getMessagePath(msgKey)}/reactions/${emoji}/${safeUsername}`);
      if (users[safeUsername]) remove(rRef);
      else set(rRef, true);
    });
    displayDiv.appendChild(badge);
  }
}

// ----------------- Chat Listeners -----------------
let unsubAdded, unsubChanged, unsubRemoved, unsubTyping;

function initChatListeners() {
  unsubAdded?.();
  unsubChanged?.();
  unsubRemoved?.();
  unsubTyping?.();

  unsubTyping = onValue(typingRef, (snap) => {
    const val = snap.val() || {};
    const others = Object.entries(val)
      .filter(([k, v]) => v && k !== safeUsername)
      .map(([, v]) => (typeof v === "string" ? v : "Someone"));
    if (others.length) {
      typingText.textContent = `${others.join(", ")} typing...`;
      typingIndicator.style.display = "flex";
    } else {
      typingIndicator.style.display = "none";
    }
  });

  unsubAdded = onChildAdded(messagesRef, (snap) => {
    const data = snap.val();
    const key = snap.key;
    if (!data || !chatBox) return;

    const path = getMessagePath(key);
    const expiresAt = computeExpiresAt(data);
    const now = Date.now();

    if (now >= expiresAt) {
      remove(ref(database, path)).catch(() => {});
      return;
    }

    const row = document.createElement("div");
    row.className = "msg";
    row.id = `msg-${key}`;

    if (data.type === "system" || data.type === "announcement") {
      row.classList.add("system-row");
      const pill = document.createElement("div");
      pill.className = data.type === "announcement" ? "system-pill announcement" : "system-pill";
      pill.textContent = data.type === "announcement" ? `📢 ${data.text}` : data.text;
      row.appendChild(pill);
      trackedMessages.set(key, { expiresAt, path, badgeEl: null, isGhost: false });
    } else {
      const isSelf = data.sender === username;
      if (isSelf) row.classList.add("self");
      if (data.ghost) row.classList.add("ghost-msg");

      const avatar = document.createElement("div");
      avatar.className = "avatar";
      avatar.style.backgroundColor = data.sender === "AI Friend" ? "#6366f1" : getSenderColor(data.sender || "?");
      avatar.textContent = data.sender === "ADMIN" ? "★" : (data.sender === "AI Friend" ? "AI" : (data.sender || "?").charAt(0).toUpperCase());

      const bubble = document.createElement("div");
      bubble.className = "msg-bubble";
      bubble.addEventListener("click", (e) => {
        if (e.target.closest("a, button, audio, video")) return;
        e.stopPropagation();
        openActionSheet(key, data, row);
      });

      const nameSpan = document.createElement("span");
      nameSpan.className = "sender";
      nameSpan.textContent = data.sender || "Unknown";
      nameSpan.style.color = getSenderColor(data.sender || "?");
      if (data.admin) nameSpan.classList.add("admin");
      bubble.appendChild(nameSpan);

      if (data.replyTo) {
        const quote = document.createElement("div");
        quote.className = "quoted-msg";
        quote.textContent = `${data.replyTo.sender}: ${data.replyTo.text}`;
        bubble.appendChild(quote);
      }

      let badgeEl = null;

      if (data.type === "image") {
        const wrap = document.createElement("div");
        wrap.className = "media-wrap";
        const img = document.createElement("img");
        img.src = data.src;
        img.className = "chat-img";
        img.onload = () => { chatBox.scrollTop = chatBox.scrollHeight; };
        wrap.appendChild(img);

        const meta = document.createElement("div");
        meta.className = "media-meta-row";
        const dl = document.createElement("a");
        dl.href = data.src;
        dl.download = `kk_img_${data.timestamp || now}.png`;
        dl.className = "download-btn";
        dl.textContent = "Download";
        meta.appendChild(dl);

        badgeEl = document.createElement("span");
        badgeEl.className = "expiry-badge";
        badgeEl.textContent = `⏱ ${formatCountdown(expiresAt - now)}`;
        meta.appendChild(badgeEl);
        wrap.appendChild(meta);
        bubble.appendChild(wrap);
      } else if (data.type === "audio") {
        const wrap = document.createElement("div");
        wrap.className = "voice-wrap";
        const audio = document.createElement("audio");
        audio.controls = true;
        audio.src = data.src;
        wrap.appendChild(audio);

        const meta = document.createElement("div");
        meta.className = "media-meta-row";
        meta.innerHTML = `<span style="font-size:0.72rem;opacity:0.7;">Voice note</span>`;
        badgeEl = document.createElement("span");
        badgeEl.className = "expiry-badge";
        badgeEl.textContent = `⏱ ${formatCountdown(expiresAt - now)}`;
        meta.appendChild(badgeEl);
        wrap.appendChild(meta);
        bubble.appendChild(wrap);
      } else if (data.type === "video") {
        const wrap = document.createElement("div");
        wrap.className = "media-wrap";
        const vid = document.createElement("video");
        vid.controls = true;
        vid.className = "chat-video";
        vid.src = data.src;
        wrap.appendChild(vid);

        const meta = document.createElement("div");
        meta.className = "media-meta-row";
        meta.innerHTML = `<span style="font-size:0.72rem;opacity:0.7;">Video</span>`;
        badgeEl = document.createElement("span");
        badgeEl.className = "expiry-badge";
        badgeEl.textContent = `⏱ ${formatCountdown(expiresAt - now)}`;
        meta.appendChild(badgeEl);
        wrap.appendChild(meta);
        bubble.appendChild(wrap);
      } else if (data.type === "file") {
        const fLink = document.createElement("a");
        fLink.href = data.src;
        fLink.download = data.fileName || "file";
        fLink.className = "file-attachment";
        fLink.textContent = `📄 ${data.fileName || "Download file"}`;
        bubble.appendChild(fLink);
      } else if (data.type === "poll" && data.poll) {
        const pc = document.createElement("div");
        pc.className = "poll-container";
        const q = document.createElement("div");
        q.className = "poll-question";
        q.textContent = data.poll.question;
        pc.appendChild(q);
        (data.poll.options || []).forEach((opt, idx) => {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "poll-option";
          btn.textContent = opt;
          btn.addEventListener("click", () => {
            if (pc.classList.contains("answered")) return;
            pc.classList.add("answered");
            pc.querySelectorAll(".poll-option").forEach((b, i) => {
              b.disabled = true;
              if (i === data.poll.answerIndex) b.classList.add("correct");
              else if (i === idx) b.classList.add("wrong");
            });
          });
          pc.appendChild(btn);
        });
        bubble.appendChild(pc);
      } else {
        const textEl = document.createElement("div");
        textEl.className = "text";
        if (data.text) row.dataset.rawText = data.text;
        textEl.innerHTML = formatMessageText(data.text);
        bubble.appendChild(textEl);
      }

      const footer = document.createElement("div");
      footer.className = "msg-footer";

      if (data.ghost) {
        badgeEl = document.createElement("span");
        badgeEl.className = "expiry-badge ghost";
        badgeEl.textContent = `👻 ${formatCountdown(expiresAt - now)}`;
        footer.appendChild(badgeEl);
      }

      if (data.edited) {
        const ed = document.createElement("span");
        ed.className = "edited-mark";
        ed.textContent = "edited";
        footer.appendChild(ed);
      }

      const timeSpan = document.createElement("span");
      timeSpan.className = "msg-time";
      timeSpan.textContent = new Date(data.timestamp || now).toLocaleTimeString([], {
        hour: "numeric",
        minute: "2-digit"
      });
      footer.appendChild(timeSpan);
      bubble.appendChild(footer);

      if (data.reactions) updateReactionsUI(bubble, data.reactions, key);

      row.appendChild(avatar);
      row.appendChild(bubble);
      trackedMessages.set(key, { expiresAt, path, badgeEl, isGhost: Boolean(data.ghost) });

      if (!isSelf && !isMuted && "Notification" in window && Notification.permission === "granted" && document.hidden) {
        new Notification(data.sender, { body: data.type === "text" ? data.text : `Sent a ${data.type}` });
      }
    }

    const nearBottom = chatBox.scrollHeight - chatBox.scrollTop - chatBox.clientHeight < 160;
    chatBox.appendChild(row);
    if (nearBottom || data.sender === username) {
      requestAnimationFrame(() => { chatBox.scrollTop = chatBox.scrollHeight; });
    }
  });

  unsubChanged = onChildChanged(messagesRef, (snap) => {
    const data = snap.val();
    const key = snap.key;
    const row = document.getElementById(`msg-${key}`);
    const bubble = row?.querySelector(".msg-bubble");
    if (!bubble || !data) return;

    if (data.type === "text") {
      if (data.text) row.dataset.rawText = data.text;
      const textEl = bubble.querySelector(".text");
      if (textEl) textEl.innerHTML = formatMessageText(data.text);
      if (data.edited && !bubble.querySelector(".edited-mark")) {
        const footer = bubble.querySelector(".msg-footer");
        const ed = document.createElement("span");
        ed.className = "edited-mark";
        ed.textContent = "edited";
        footer?.insertBefore(ed, footer.querySelector(".msg-time"));
      }
    }
    updateReactionsUI(bubble, data.reactions, key);
  });

  unsubRemoved = onChildRemoved(messagesRef, (snap) => {
    trackedMessages.delete(snap.key);
    document.getElementById(`msg-${snap.key}`)?.remove();
  });
}

initChatListeners();

// ----------------- Admin Controls -----------------
announceBtn?.addEventListener("click", () => {
  const text = announcementInput.value.trim();
  if (!text) return;
  const now = Date.now();
  push(messagesRef, { type: "announcement", text, sender: "ADMIN", admin: true, timestamp: now, expiresAt: now + EXPIRY_MESSAGE_MS });
  announcementInput.value = "";
});

clearChatBtn?.addEventListener("click", () => {
  if (confirm(`Clear all messages in ${currentRoom}?`)) {
    remove(messagesRef);
    chatBox.innerHTML = "";
    trackedMessages.clear();
  }
});

clearAIBtn?.addEventListener("click", async () => {
  if (!confirm(`Delete all AI messages in ${currentRoom}?`)) return;
  const snap = await get(messagesRef);
  if (!snap.exists()) return;
  for (const [k, v] of Object.entries(snap.val())) {
    if (v.sender === "AI Friend") remove(ref(database, getMessagePath(k)));
  }
});

exportChatBtn?.addEventListener("click", async () => {
  const snap = await get(messagesRef);
  if (!snap.exists()) return alert("No messages to export.");
  let out = `KK Chat Export (${currentRoom})\n\n`;
  for (const [, v] of Object.entries(snap.val())) {
    out += `[${new Date(v.timestamp || Date.now()).toLocaleString()}] ${v.sender || "System"}: ${v.text || "[" + v.type + "]"}\n`;
  }
  const blob = new Blob([out], { type: "text/plain" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `KK_Chat_${currentRoom}.txt`;
  a.click();
  URL.revokeObjectURL(url);
});

closeAdminBtn?.addEventListener("click", () => { adminPanel.style.display = "none"; });
adminPanelBtn?.addEventListener("click", () => { adminPanel.style.display = "flex"; });
