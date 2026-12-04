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

// ----------------- Expiry Constants -----------------
const EXPIRY_MEDIA_MS = 3 * 60 * 1000;       // 3 minutes (images, voice notes, videos)
const EXPIRY_GHOST_MS = 30 * 1000;           // 30 seconds (ghost messages)
const EXPIRY_MESSAGE_MS = 48 * 60 * 60 * 1000; // 48 hours (all other messages)
const MAX_ROOM_MESSAGES = 100;

// ----------------- Firebase Setup -----------------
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
  const palette = ["#38bdf8", "#a78bfa", "#fb7185", "#34d399", "#fbbf24", "#f472b6", "#60a5fa", "#2dd4bf"];
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = name.charCodeAt(i) + ((hash << 5) - hash);
  return palette[Math.abs(hash) % palette.length];
};

const formatCountdown = (msRemaining) => {
  const totalSec = Math.max(0, Math.ceil(msRemaining / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = String(totalSec % 60).padStart(2, "0");
  return `${mins}:${secs}`;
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
const sendBtn = document.getElementById("sendBtn");
const usernameModal = document.getElementById("usernameModal");
const usernameInput = document.getElementById("usernameInput");
const setNameBtn = document.getElementById("setNameBtn");
const typingIndicator = document.getElementById("typingIndicator");
const typingText = document.getElementById("typingText");
const onlineCount = document.getElementById("onlineCount");
const adminPanel = document.getElementById("adminPanel");
const recordBtn = document.getElementById("recordBtn");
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
const ghostModeToggle = document.getElementById("ghostModeToggle");
const charCount = document.getElementById("charCount");

// ----------------- Theme Toggle -----------------
const savedTheme = localStorage.getItem("kk_theme");
if (savedTheme) document.body.setAttribute("data-theme", savedTheme);

document.getElementById("toggleThemeBtn")?.addEventListener("click", () => {
  const next = document.body.getAttribute("data-theme") === "dark" ? "light" : "dark";
  document.body.setAttribute("data-theme", next);
  localStorage.setItem("kk_theme", next);
});

// ----------------- Sounds -----------------
const joinSound = new Audio("https://actions.google.com/sounds/v1/cartoon/wood_plank_flicks.ogg");
const adminDing = new Audio("https://actions.google.com/sounds/v1/alarms/beep_short.ogg");

// ----------------- State -----------------
let username = null;
let safeUsername = null;
let isAdmin = false;
let onlineUsersBefore = 0;
let isMuted = false;
let replyTarget = null;

// Track active messages for unified expiration sweep: key -> { expiresAt, path, badgeEl, isGhost }
const trackedMessages = new Map();

// ----------------- Global Expiration Sweep (Runs Every 1s) -----------------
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

// ----------------- Mute & Puter Controls -----------------
muteSoundBtn?.addEventListener("click", () => {
  isMuted = !isMuted;
  muteSoundBtn.classList.toggle("active", isMuted);
  muteSoundBtn.title = isMuted ? "Unmute sounds" : "Mute sounds";
});

const syncPuterIcon = () => {
  if (hasPuter() && puter.auth.isSignedIn()) {
    puterAuthBtn?.classList.add("active");
  } else {
    puterAuthBtn?.classList.remove("active");
  }
};
window.addEventListener("load", syncPuterIcon);

puterAuthBtn?.addEventListener("click", async () => {
  if (!hasPuter()) return alert("Puter AI SDK is still loading. Try again in a moment.");
  if (puter.auth.isSignedIn()) {
    puter.auth.signOut();
    syncPuterIcon();
  } else {
    try {
      await puter.auth.signIn();
      syncPuterIcon();
    } catch (err) {
      console.error("Puter auth canceled", err);
    }
  }
});

// ----------------- Set Username -----------------
function joinChat() {
  const name = usernameInput.value.trim();
  if (!name) return alert("Enter a valid display name.");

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
    text: `${username} joined the chat`,
    timestamp: now,
    expiresAt: now + EXPIRY_MESSAGE_MS
  });

  input?.focus();
}

setNameBtn?.addEventListener("click", joinChat);
usernameInput?.addEventListener("keydown", (e) => {
  if (e.key === "Enter") joinChat();
});

// ----------------- Typing Indicator -----------------
let typingTimeout;
input?.addEventListener("input", () => {
  if (charCount) charCount.textContent = `${input.value.length}/500`;
  if (!safeUsername) return;

  const uRef = ref(database, getTypingPath(safeUsername));
  set(uRef, username);
  onDisconnect(uRef).remove();

  clearTimeout(typingTimeout);
  typingTimeout = setTimeout(() => {
    remove(uRef).catch(() => {});
  }, 1500);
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

// ----------------- Scroll Helper -----------------
chatBox?.addEventListener("scroll", () => {
  const distanceFromBottom = chatBox.scrollHeight - chatBox.scrollTop - chatBox.clientHeight;
  scrollToBottomBtn.style.display = distanceFromBottom > 180 ? "flex" : "none";
});

scrollToBottomBtn?.addEventListener("click", () => {
  chatBox.scrollTop = chatBox.scrollHeight;
});

// ----------------- Emoji Picker -----------------
const commonEmojis = ["😀", "😂", "🥰", "😎", "🤔", "😢", "😡", "👍", "👎", "🙏", "🔥", "✨", "🎉", "❤️", "💯", "👀", "🙌", "✅"];
commonEmojis.forEach((em) => {
  const span = document.createElement("span");
  span.className = "emoji-item";
  span.textContent = em;
  span.addEventListener("click", () => {
    input.value += em;
    if (charCount) charCount.textContent = `${input.value.length}/500`;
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
  if (!e.target.closest(".msg-action-btn") && !e.target.closest(".reaction-picker")) {
    document.querySelectorAll(".reaction-picker").forEach((p) => p.remove());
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
  const visible = searchBarWrap.style.display === "flex";
  searchBarWrap.style.display = visible ? "none" : "flex";
  if (!visible) searchInput.focus();
  else {
    searchInput.value = "";
    filterMessages("");
  }
});

closeSearchBtn?.addEventListener("click", () => {
  searchBarWrap.style.display = "none";
  searchInput.value = "";
  filterMessages("");
});

function filterMessages(term) {
  const q = term.trim().toLowerCase();
  document.querySelectorAll("#chatBox .msg").forEach((msg) => {
    msg.style.display = !q || msg.textContent.toLowerCase().includes(q) ? "flex" : "none";
  });
}

searchInput?.addEventListener("input", (e) => filterMessages(e.target.value));

// ----------------- Formatting Buttons -----------------
const insertFmt = (t1, t2 = t1) => {
  if (!input) return;
  const s = input.selectionStart;
  const e = input.selectionEnd;
  const v = input.value;
  input.value = v.substring(0, s) + t1 + v.substring(s, e) + t2 + v.substring(e);
  if (charCount) charCount.textContent = `${input.value.length}/500`;
  input.focus();
};

document.getElementById("fmtBold")?.addEventListener("click", () => insertFmt("*"));
document.getElementById("fmtItalic")?.addEventListener("click", () => insertFmt("_"));
document.getElementById("fmtStrike")?.addEventListener("click", () => insertFmt("~"));
document.getElementById("fmtCode")?.addEventListener("click", () => insertFmt("```\n", "\n```"));

// ----------------- Voice Recording (3 min auto-delete) -----------------
let mediaRecorder = null;
let audioChunks = [];
let isRecording = false;
let recordTimerInterval = null;

recordBtn?.addEventListener("click", async () => {
  if (!username) return alert("Enter a display name first.");

  if (!isRecording) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaRecorder = new MediaRecorder(stream);
      audioChunks = [];
      mediaRecorder.start();
      isRecording = true;
      recordBtn.classList.add("recording");

      let seconds = 0;
      recordingOverlay.style.display = "flex";
      recordingTimer.textContent = "00:00";
      recordTimerInterval = setInterval(() => {
        seconds++;
        const m = String(Math.floor(seconds / 60)).padStart(2, "0");
        const s = String(seconds % 60).padStart(2, "0");
        recordingTimer.textContent = `${m}:${s}`;
      }, 1000);

      mediaRecorder.addEventListener("dataavailable", (e) => {
        if (e.data.size > 0) audioChunks.push(e.data);
      });

      mediaRecorder.addEventListener("stop", () => {
        const audioBlob = new Blob(audioChunks, { type: "audio/webm" });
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
        reader.readAsDataURL(audioBlob);
        audioChunks = [];
      });
    } catch (err) {
      console.error("Microphone error:", err);
      alert("Microphone permission is required for voice notes.");
    }
  } else {
    mediaRecorder?.stop();
    isRecording = false;
    recordBtn.classList.remove("recording");
    clearInterval(recordTimerInterval);
    recordingOverlay.style.display = "none";
    mediaRecorder?.stream.getTracks().forEach((t) => t.stop());
  }
});

// ----------------- File / Image Upload (Images & Videos: 3 min; Docs: 48h) -----------------
uploadImageBtn?.addEventListener("click", () => {
  if (!username) return alert("Enter a display name first.");
  imageUploadInput.click();
});

imageUploadInput?.addEventListener("change", (e) => {
  const file = e.target.files[0];
  if (!file) return;

  if (file.size > 10 * 1024 * 1024) {
    alert("File is too large (max 10 MB).");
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

// ----------------- Prune Oldest Messages in Current Room -----------------
async function pruneCurrentRoom() {
  try {
    const snapshot = await get(messagesRef);
    if (!snapshot.exists()) return;
    const entries = Object.entries(snapshot.val()).sort(
      (a, b) => (a[1].timestamp || 0) - (b[1].timestamp || 0)
    );
    if (entries.length > MAX_ROOM_MESSAGES) {
      const toDelete = entries.slice(0, entries.length - MAX_ROOM_MESSAGES);
      toDelete.forEach(([k]) => remove(ref(database, getMessagePath(k))).catch(() => {}));
    }
  } catch (err) {
    console.error("Prune error:", err);
  }
}

// ----------------- Send Message -----------------
async function sendMessage() {
  if (!username) return;
  const msg = input.value.trim();
  if (!msg) return;

  if (isAdmin && msg === "/clear") {
    remove(messagesRef);
    chatBox.innerHTML = "";
    trackedMessages.clear();
    input.value = "";
    if (charCount) charCount.textContent = "0/500";
    return;
  }

  if (msg.toLowerCase().startsWith("@ai")) {
    if (!hasPuter()) return alert("Puter AI is unavailable right now.");
    if (!puter.auth.isSignedIn()) {
      try {
        await puter.auth.signIn();
        syncPuterIcon();
      } catch {
        alert("Sign in to Puter to use @ai features.");
        return;
      }
    }
  }

  const isGhost = Boolean(ghostModeToggle?.checked);
  const now = Date.now();

  push(messagesRef, {
    type: "text",
    text: msg,
    sender: username,
    admin: isAdmin,
    replyTo: replyTarget,
    ghost: isGhost,
    timestamp: now,
    expiresAt: now + (isGhost ? EXPIRY_GHOST_MS : EXPIRY_MESSAGE_MS)
  });

  input.value = "";
  if (charCount) charCount.textContent = "0/500";
  remove(ref(database, getTypingPath(safeUsername))).catch(() => {});

  replyTarget = null;
  if (replyPreview) replyPreview.style.display = "none";

  if (isAdmin && !isMuted) adminDing.play().catch(() => {});

  pruneCurrentRoom();

  // Puter AI handling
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
  const aiTypingRef = ref(database, getTypingPath("AI_Friend"));
  try {
    set(aiTypingRef, "AI Friend");
    const imageElement = await puter.ai.txt2img(prompt);
    const now = Date.now();
    push(messagesRef, {
      type: "image",
      src: imageElement.src,
      sender: "AI Friend",
      admin: false,
      timestamp: now,
      expiresAt: now + EXPIRY_MEDIA_MS
    });
  } catch (err) {
    console.error("AI image error:", err);
  } finally {
    remove(aiTypingRef).catch(() => {});
  }
}

async function getAIPollResponse(topic) {
  const aiTypingRef = ref(database, getTypingPath("AI_Friend"));
  try {
    set(aiTypingRef, "AI Friend");
    const prompt = `Create a multiple choice question about ${topic}. Return ONLY valid JSON: {"question": "Question text?", "options": ["Option 1", "Option 2", "Option 3", "Option 4"], "answerIndex": 0}. No markdown.`;
    const response = await puter.ai.chat(prompt, { response_format: { type: "json_object" } });
    let content = typeof response === "string" ? response : (response?.message?.content || "{}");
    if (Array.isArray(content)) content = content[0]?.text || "{}";
    content = content.replace(/```json|```/g, "").trim();
    const pollData = JSON.parse(content);

    const now = Date.now();
    push(messagesRef, {
      type: "poll",
      poll: pollData,
      sender: "AI Friend",
      admin: false,
      timestamp: now,
      expiresAt: now + EXPIRY_MESSAGE_MS
    });
  } catch (err) {
    console.error("AI poll error:", err);
  } finally {
    remove(aiTypingRef).catch(() => {});
  }
}

async function getAIResponse(userMsg) {
  const aiTypingRef = ref(database, getTypingPath("AI_Friend"));
  try {
    set(aiTypingRef, "AI Friend");
    const prompt = `Act as a friendly group chat companion. Reply naturally and concisely under 30 words. Message: "${userMsg}"`;
    const response = await puter.ai.chat(prompt);
    let answerText = typeof response === "string" ? response : (response?.message?.content || "...");
    if (Array.isArray(answerText)) answerText = answerText[0]?.text || "...";

    const now = Date.now();
    push(messagesRef, {
      type: "text",
      text: answerText,
      sender: "AI Friend",
      admin: false,
      timestamp: now,
      expiresAt: now + EXPIRY_MESSAGE_MS
    });
  } catch (err) {
    console.error("AI chat error:", err);
  } finally {
    remove(aiTypingRef).catch(() => {});
  }
}

sendBtn?.addEventListener("click", sendMessage);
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
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

  return escaped
    .replace(/```([\s\S]*?)```/g, '<pre class="code-block"><code>$1</code></pre>')
    .replace(/\*(.*?)\*/g, "<strong>$1</strong>")
    .replace(/_(.*?)_/g, "<em>$1</em>")
    .replace(/~(.*?)~/g, "<del>$1</del>")
    .replace(/(https?:\/\/[^\s<"&']+)/g, '<a href="$1" target="_blank" rel="noopener noreferrer" class="chat-link">$1</a>')
    .replace(/@(\w+)/g, '<span class="tagged">@$1</span>');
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
    if (names.length === 0) continue;

    const badge = document.createElement("span");
    badge.className = "reaction-badge";
    badge.textContent = `${emoji} ${names.length}`;
    badge.title = names.join(", ");
    badge.addEventListener("click", () => {
      if (!safeUsername) return;
      const reactRef = ref(database, `${getMessagePath(msgKey)}/reactions/${emoji}/${safeUsername}`);
      if (users[safeUsername]) remove(reactRef);
      else set(reactRef, true);
    });
    displayDiv.appendChild(badge);
  }
}

// ----------------- Dynamic Chat Listeners -----------------
let unsubAdded, unsubChanged, unsubRemoved, unsubTyping;

function initChatListeners() {
  unsubAdded?.();
  unsubChanged?.();
  unsubRemoved?.();
  unsubTyping?.();

  unsubTyping = onValue(typingRef, (snapshot) => {
    const typingUsers = snapshot.val() || {};
    const others = Object.entries(typingUsers)
      .filter(([k, val]) => val && k !== safeUsername)
      .map(([, val]) => (typeof val === "string" ? val : "Someone"));

    if (others.length > 0) {
      typingText.textContent = `${others.join(", ")} typing`;
      typingIndicator.style.display = "flex";
    } else {
      typingIndicator.style.display = "none";
    }
  });

  unsubAdded = onChildAdded(messagesRef, (snapshot) => {
    const data = snapshot.val();
    const key = snapshot.key;
    if (!data || !chatBox) return;

    const path = getMessagePath(key);
    const expiresAt = computeExpiresAt(data);
    const now = Date.now();

    // Already expired? Delete immediately from Firebase and skip rendering.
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
      pill.textContent = data.type === "announcement" ? `Announcement: ${data.text}` : data.text;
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

      // Header: Sender + Actions
      const header = document.createElement("div");
      header.className = "msg-header";

      const nameSpan = document.createElement("span");
      nameSpan.className = "sender";
      nameSpan.textContent = data.sender || "Unknown";
      nameSpan.style.color = getSenderColor(data.sender || "?");
      if (data.admin) nameSpan.classList.add("admin");

      const actions = document.createElement("div");
      actions.className = "msg-actions";

      // React button
      const reactBtn = document.createElement("button");
      reactBtn.type = "button";
      reactBtn.className = "msg-action-btn";
      reactBtn.title = "React";
      reactBtn.textContent = "☺";
      reactBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        document.querySelectorAll(".reaction-picker").forEach((p) => p.remove());
        const picker = document.createElement("div");
        picker.className = "reaction-picker";
        ["👍", "❤️", "😂", "😮", "😢", "🙏"].forEach((em) => {
          const sp = document.createElement("span");
          sp.textContent = em;
          sp.addEventListener("click", (ev) => {
            ev.stopPropagation();
            if (!safeUsername) return;
            set(ref(database, `${path}/reactions/${em}/${safeUsername}`), true);
            picker.remove();
          });
          picker.appendChild(sp);
        });
        bubble.appendChild(picker);
      });
      actions.appendChild(reactBtn);

      // Reply button
      const replyBtn = document.createElement("button");
      replyBtn.type = "button";
      replyBtn.className = "msg-action-btn";
      replyBtn.title = "Reply";
      replyBtn.textContent = "↩";
      replyBtn.addEventListener("click", () => {
        replyTarget = { sender: data.sender, text: row.dataset.rawText || data.text || `[${data.type}]` };
        replyPreviewText.textContent = `${data.sender}: ${replyTarget.text}`;
        replyPreview.style.display = "flex";
        input.focus();
      });
      actions.appendChild(replyBtn);

      // Copy & TTS for text
      if (data.type === "text" || data.type === "poll") {
        const copyBtn = document.createElement("button");
        copyBtn.type = "button";
        copyBtn.className = "msg-action-btn";
        copyBtn.title = "Copy";
        copyBtn.textContent = "⧉";
        copyBtn.addEventListener("click", () => {
          navigator.clipboard.writeText(row.dataset.rawText || data.text || data.poll?.question || "");
        });
        actions.appendChild(copyBtn);
      }

      if (data.type === "text") {
        const ttsBtn = document.createElement("button");
        ttsBtn.type = "button";
        ttsBtn.className = "msg-action-btn";
        ttsBtn.title = "Read aloud";
        ttsBtn.textContent = "♪";
        ttsBtn.addEventListener("click", async () => {
          if (!hasPuter()) return;
          try {
            if (!puter.auth.isSignedIn()) {
              await puter.auth.signIn();
              syncPuterIcon();
            }
            const audio = await puter.ai.txt2speech(row.dataset.rawText || data.text);
            audio.play();
          } catch {
            alert("Sign in to Puter to use Read Aloud.");
          }
        });
        actions.appendChild(ttsBtn);
      }

      // Edit (within 1 min, own text messages)
      if (data.type === "text" && isSelf && Date.now() - (data.timestamp || 0) <= 60000) {
        const editBtn = document.createElement("button");
        editBtn.type = "button";
        editBtn.className = "msg-action-btn";
        editBtn.title = "Edit";
        editBtn.textContent = "✎";
        editBtn.addEventListener("click", () => {
          if (Date.now() - (data.timestamp || 0) > 60000) {
            editBtn.remove();
            return alert("Messages can only be edited within 1 minute.");
          }
          const currentText = row.dataset.rawText || data.text;
          const nextText = prompt("Edit message:", currentText);
          if (nextText !== null && nextText.trim() && nextText.trim() !== currentText) {
            update(ref(database, path), { text: nextText.trim(), edited: true });
          }
        });
        actions.appendChild(editBtn);
      }

      // Delete
      if (isAdmin || isSelf) {
        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "msg-action-btn";
        delBtn.title = "Delete";
        delBtn.textContent = "✕";
        delBtn.addEventListener("click", () => {
          if (confirm("Delete this message?")) remove(ref(database, path));
        });
        actions.appendChild(delBtn);
      }

      header.appendChild(nameSpan);
      header.appendChild(actions);
      bubble.appendChild(header);

      // Quoted reply
      if (data.replyTo) {
        const quote = document.createElement("div");
        quote.className = "quoted-msg";
        quote.textContent = `${data.replyTo.sender}: ${data.replyTo.text}`;
        bubble.appendChild(quote);
      }

      // Content + optional countdown badge
      let badgeEl = null;

      if (data.type === "image") {
        const wrap = document.createElement("div");
        wrap.className = "media-wrap";

        const img = document.createElement("img");
        img.src = data.src;
        img.className = "chat-img";
        img.alt = "Shared image";
        img.onload = () => { chatBox.scrollTop = chatBox.scrollHeight; };
        wrap.appendChild(img);

        const metaRow = document.createElement("div");
        metaRow.className = "media-meta-row";

        const dl = document.createElement("a");
        dl.href = data.src;
        dl.download = `kk_image_${data.timestamp || Date.now()}.png`;
        dl.className = "download-btn";
        dl.textContent = "Download";
        metaRow.appendChild(dl);

        badgeEl = document.createElement("span");
        badgeEl.className = "expiry-badge";
        badgeEl.textContent = `⏱ ${formatCountdown(expiresAt - now)}`;
        metaRow.appendChild(badgeEl);

        wrap.appendChild(metaRow);
        bubble.appendChild(wrap);
      } else if (data.type === "audio") {
        const wrap = document.createElement("div");
        wrap.className = "voice-wrap";

        const audio = document.createElement("audio");
        audio.controls = true;
        audio.src = data.src;
        wrap.appendChild(audio);

        const metaRow = document.createElement("div");
        metaRow.className = "media-meta-row";
        metaRow.innerHTML = `<span style="font-size:0.72rem;opacity:0.75;">Voice note</span>`;

        badgeEl = document.createElement("span");
        badgeEl.className = "expiry-badge";
        badgeEl.textContent = `⏱ ${formatCountdown(expiresAt - now)}`;
        metaRow.appendChild(badgeEl);

        wrap.appendChild(metaRow);
        bubble.appendChild(wrap);
      } else if (data.type === "video") {
        const wrap = document.createElement("div");
        wrap.className = "media-wrap";

        const vid = document.createElement("video");
        vid.controls = true;
        vid.className = "chat-video";
        vid.src = data.src;
        wrap.appendChild(vid);

        const metaRow = document.createElement("div");
        metaRow.className = "media-meta-row";
        metaRow.innerHTML = `<span style="font-size:0.72rem;opacity:0.75;">Video</span>`;

        badgeEl = document.createElement("span");
        badgeEl.className = "expiry-badge";
        badgeEl.textContent = `⏱ ${formatCountdown(expiresAt - now)}`;
        metaRow.appendChild(badgeEl);

        wrap.appendChild(metaRow);
        bubble.appendChild(wrap);
      } else if (data.type === "file") {
        const fLink = document.createElement("a");
        fLink.href = data.src;
        fLink.download = data.fileName || "attachment";
        fLink.className = "file-attachment";
        fLink.textContent = `📄 ${data.fileName || "Download file"}`;
        bubble.appendChild(fLink);
      } else if (data.type === "poll" && data.poll) {
        const pollContainer = document.createElement("div");
        pollContainer.className = "poll-container";

        const qDiv = document.createElement("div");
        qDiv.className = "poll-question";
        qDiv.textContent = data.poll.question;
        pollContainer.appendChild(qDiv);

        (data.poll.options || []).forEach((opt, idx) => {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "poll-option";
          btn.textContent = opt;
          btn.addEventListener("click", () => {
            if (pollContainer.classList.contains("answered")) return;
            pollContainer.classList.add("answered");
            pollContainer.querySelectorAll(".poll-option").forEach((b, i) => {
              b.disabled = true;
              if (i === data.poll.answerIndex) b.classList.add("correct");
              else if (i === idx) b.classList.add("wrong");
            });
          });
          pollContainer.appendChild(btn);
        });
        bubble.appendChild(pollContainer);
      } else {
        const textSpan = document.createElement("div");
        textSpan.className = "text";
        if (data.text) row.dataset.rawText = data.text;
        textSpan.innerHTML = formatMessageText(data.text);
        bubble.appendChild(textSpan);
      }

      // Footer: Ghost badge (if ghost), edited mark, timestamp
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
        hour: "2-digit",
        minute: "2-digit"
      });
      footer.appendChild(timeSpan);
      bubble.appendChild(footer);

      if (data.reactions) updateReactionsUI(bubble, data.reactions, key);

      row.appendChild(avatar);
      row.appendChild(bubble);

      trackedMessages.set(key, {
        expiresAt,
        path,
        badgeEl,
        isGhost: Boolean(data.ghost)
      });

      // Desktop notifications
      if (!isSelf && !isMuted && "Notification" in window && Notification.permission === "granted" && document.hidden) {
        new Notification(data.sender, {
          body: data.type === "text" ? data.text : `Sent a ${data.type}`
        });
      }
    }

    const nearBottom = chatBox.scrollHeight - chatBox.scrollTop - chatBox.clientHeight < 160;
    chatBox.appendChild(row);
    if (nearBottom || data.sender === username) {
      requestAnimationFrame(() => {
        chatBox.scrollTop = chatBox.scrollHeight;
      });
    }
  });

  unsubChanged = onChildChanged(messagesRef, (snapshot) => {
    const data = snapshot.val();
    const key = snapshot.key;
    const row = document.getElementById(`msg-${key}`);
    if (!row || !data || data.type === "system") return;

    const bubble = row.querySelector(".msg-bubble");
    if (!bubble) return;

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

  unsubRemoved = onChildRemoved(messagesRef, (snapshot) => {
    const key = snapshot.key;
    trackedMessages.delete(key);
    document.getElementById(`msg-${key}`)?.remove();
  });
}

initChatListeners();

// ----------------- Admin Controls -----------------
announceBtn?.addEventListener("click", () => {
  const text = announcementInput.value.trim();
  if (!text) return;
  const now = Date.now();
  push(messagesRef, {
    type: "announcement",
    text,
    sender: "ADMIN",
    admin: true,
    timestamp: now,
    expiresAt: now + EXPIRY_MESSAGE_MS
  });
  announcementInput.value = "";
});

clearChatBtn?.addEventListener("click", () => {
  if (confirm(`Delete all messages in #${currentRoom}?`)) {
    remove(messagesRef);
    chatBox.innerHTML = "";
    trackedMessages.clear();
  }
});

clearAIBtn?.addEventListener("click", async () => {
  if (!confirm(`Delete all AI messages in #${currentRoom}?`)) return;
  const snapshot = await get(messagesRef);
  if (!snapshot.exists()) return;
  for (const [key, msgData] of Object.entries(snapshot.val())) {
    if (msgData.sender === "AI Friend") {
      remove(ref(database, getMessagePath(key)));
    }
  }
});

exportChatBtn?.addEventListener("click", async () => {
  const snapshot = await get(messagesRef);
  if (!snapshot.exists()) return alert("No messages to export.");
  let exportText = `KK Chat Export (#${currentRoom})\n\n`;
  for (const [, msgData] of Object.entries(snapshot.val())) {
    const time = new Date(msgData.timestamp || Date.now()).toLocaleString();
    exportText += `[${time}] ${msgData.sender || "System"}: ${msgData.text || "[" + msgData.type + "]"}\n`;
  }
  const blob = new Blob([exportText], { type: "text/plain" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `KK_Chat_${currentRoom}_${Date.now()}.txt`;
  a.click();
  URL.revokeObjectURL(url);
});

closeAdminBtn?.addEventListener("click", () => { adminPanel.style.display = "none"; });
adminPanelBtn?.addEventListener("click", () => { adminPanel.style.display = "flex"; });
