// =========================================================
// 南光國小｜英語朗讀比賽互動教練（PWA 智慧分流 + Google Drive 雲端繳交版）
// =========================================================

const GAS_UPLOAD_URL = "https://script.google.com/macros/s/AKfycbxgukNPP9D_Aeq96Igluc1pQxgPoqaLfew1t9PMuCoZDHQhq1vfJO8bQXGtZlqjlyHd/exec";

const STORIES = window.STORIES_DATA || [];

let currentStoryIdx = 0;
let currentSceneIdx = 0;
let speechRate = 1.0;
let showChinese = true;
let isPlayingFullStory = false;
let isPlayingRealVoice = false;

const sharedAudio = new Audio();
sharedAudio.setAttribute("playsinline", "");
let currentOnEnded = null;
let lastActiveSentIdx = -1;

let mediaRecorder = null;
let audioChunks = [];
let recordedBlob = null;
let recordedAudioUrl = null;
let recordedMimeType = "audio/mp4";
let recordedStoryIdx = 0;
let recordedSceneIdx = 0;
let isRecording = false;
let isUploading = false;

// =========================================================
// 學生資料自動載入與記憶（支援網址參數 ?class=三年甲班）
// =========================================================
function initStudentInfo() {
  const classInput = document.getElementById("studentClass");
  const seatInput = document.getElementById("studentSeat");
  const nameInput = document.getElementById("studentName");
  if (!classInput || !seatInput || !nameInput) return;

  const urlParams = new URLSearchParams(window.location.search);
  const urlClass = urlParams.get("class");

  const savedClass = localStorage.getItem("nk_student_class") || "";
  const savedSeat = localStorage.getItem("nk_student_seat") || "";
  const savedName = localStorage.getItem("nk_student_name") || "";

  classInput.value = urlClass ? urlClass.trim() : savedClass;
  seatInput.value = savedSeat;
  nameInput.value = savedName;

  [classInput, seatInput, nameInput].forEach((el) => {
    el.addEventListener("change", saveStudentInfoToLocal);
  });
}

function saveStudentInfoToLocal() {
  const classVal = (document.getElementById("studentClass")?.value || "").trim();
  const seatVal = (document.getElementById("studentSeat")?.value || "").trim();
  const nameVal = (document.getElementById("studentName")?.value || "").trim();

  localStorage.setItem("nk_student_class", classVal);
  localStorage.setItem("nk_student_seat", seatVal);
  localStorage.setItem("nk_student_name", nameVal);
}

// =========================================================
// PWA 環境偵測與跨裝置一鍵安裝分流（Windows / iPad / Android / LINE）
// =========================================================
let deferredInstallPrompt = null;

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}

function isStandaloneMode() {
  return window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
}

function isLineBrowser() {
  return /Line\//i.test(navigator.userAgent || "");
}

function isIosDevice() {
  const ua = navigator.userAgent || "";
  return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

function isAndroidDevice() {
  return /Android/i.test(navigator.userAgent || "");
}

function isMobileOrTablet() {
  const ua = navigator.userAgent || "";
  return isIosDevice() || /Android|Mobi|Tablet|PlayBook|Silk/i.test(ua);
}

window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  initPwaBanner();
});

window.addEventListener("appinstalled", () => {
  deferredInstallPrompt = null;
  const banner = document.getElementById("pwaInstallBanner");
  const headerWrap = document.getElementById("headerInstallWrap");
  if (banner) banner.style.display = "none";
  if (headerWrap) headerWrap.style.display = "none";
  logEvent("安裝PWA成功");
});

function initPwaBanner() {
  const banner = document.getElementById("pwaInstallBanner");
  const btn = document.getElementById("installAppBtn");
  const titleEl = document.getElementById("pwaBannerTitle");
  const descEl = document.getElementById("pwaBannerDesc");
  const headerWrap = document.getElementById("headerInstallWrap");

  // 若已透過桌面捷徑或主畫面 APP 開啟，隱藏所有安裝提示
  if (isStandaloneMode()) {
    if (banner) banner.style.display = "none";
    if (headerWrap) headerWrap.style.display = "none";
    return;
  }

  // 未安裝狀態下，標題列永遠顯示「建立桌面捷徑 / 安裝 APP」按鈕（支援電腦與平板手機）
  if (headerWrap) {
    headerWrap.style.display = "flex";
  }

  if (!banner || !btn) return;

  // 行動端額外顯示頂部橫幅（除非使用者手動關閉過）
  if (!isMobileOrTablet() || sessionStorage.getItem("pwa_banner_dismissed") === "1") {
    banner.style.display = "none";
    return;
  }

  banner.style.display = "flex";

  if (isLineBrowser()) {
    titleEl.textContent = "在 LINE 裡無法直接安裝 APP";
    descEl.textContent = "點右側查看如何用 Safari / Chrome 開啟並加入主畫面";
    btn.textContent = "📲 安裝步驟";
  } else if (deferredInstallPrompt) {
    titleEl.textContent = "加到手機／平板主畫面當 APP";
    descEl.textContent = "全螢幕練習免網址列，隨時一鍵開啟";
    btn.textContent = "📲 一鍵安裝";
  } else if (isIosDevice()) {
    titleEl.textContent = "加到 iPhone / iPad 主畫面";
    descEl.textContent = "依 3 個步驟即可像 APP 一樣全螢幕開啟";
    btn.textContent = "📲 iOS 步驟";
  } else {
    titleEl.textContent = "加到主畫面當成 APP 使用";
    descEl.textContent = "點擊查看瀏覽器加入主畫面步驟";
    btn.textContent = "📲 安裝教學";
  }
}

function dismissInstallBanner() {
  sessionStorage.setItem("pwa_banner_dismissed", "1");
  const banner = document.getElementById("pwaInstallBanner");
  if (banner) banner.style.display = "none";
}

async function triggerInstallApp() {
  logEvent("點擊安裝APP");

  // Windows (Chrome/Edge) 或 Android (Chrome) 若有原生安裝事件，直接一鍵跳出系統安裝視窗
  if (deferredInstallPrompt && !isLineBrowser()) {
    deferredInstallPrompt.prompt();
    const { outcome } = await deferredInstallPrompt.userChoice;
    if (outcome === "accepted") {
      deferredInstallPrompt = null;
      const banner = document.getElementById("pwaInstallBanner");
      const headerWrap = document.getElementById("headerInstallWrap");
      if (banner) banner.style.display = "none";
      if (headerWrap) headerWrap.style.display = "none";
    }
    return;
  }

  const modal = document.getElementById("pwaGuideModal");
  const modalTitle = document.getElementById("pwaModalTitle");
  const modalBody = document.getElementById("pwaModalBody");
  const copyBtn = document.getElementById("copyUrlBtn");
  if (!modal || !modalBody) return;

  if (isLineBrowser()) {
    modalTitle.textContent = "⚠️ 請先跳出 LINE 瀏覽器再安裝";
    copyBtn.style.display = "inline-flex";
    modalBody.innerHTML = `
      <p>LINE 內建瀏覽器不支援「加入主畫面」功能，請先切換到手機原本的瀏覽器：</p>
      <div class="pwa-step">
        <span class="step-num">1</span>
        <div>點擊 LINE 畫面右下角（或右上角）的 <strong>「⋮」或「分享」圖示</strong></div>
      </div>
      <div class="pwa-step">
        <span class="step-num">2</span>
        <div>選擇 <strong>「使用預設瀏覽器開啟」</strong>（iPhone/iPad 為 Safari，Android 為 Chrome）</div>
      </div>
      <div class="pwa-step">
        <span class="step-num">3</span>
        <div>開啟後再點擊上方 <strong>「📲 建立桌面捷徑 / 安裝 APP」</strong> 按鈕即可完成！（或點下方複製網址貼到瀏覽器）</div>
      </div>
    `;
  } else if (isIosDevice()) {
    modalTitle.textContent = "📲 iPhone / iPad 加入主畫面步驟";
    copyBtn.style.display = "none";
    modalBody.innerHTML = `
      <p>蘋果系統需手動加入主畫面，完成後點擊桌面圖示即可像 APP 一樣全螢幕開啟：</p>
      <div class="pwa-step">
        <span class="step-num">1</span>
        <div>點擊 Safari 下方（iPad 在右上角）的 <strong>「分享」按鈕（方框向上箭頭 ⬆️）</strong></div>
      </div>
      <div class="pwa-step">
        <span class="step-num">2</span>
        <div>向下滑動選單，點選 <strong>「加入主畫面」➕</strong></div>
      </div>
      <div class="pwa-step">
        <span class="step-num">3</span>
        <div>點擊右上角 <strong>「新增」</strong>，桌面就會出現「南光英語朗讀」圖示囉！</div>
      </div>
    `;
  } else if (isAndroidDevice()) {
    modalTitle.textContent = "📲 Android 加入主畫面步驟";
    copyBtn.style.display = "none";
    modalBody.innerHTML = `
      <p>若瀏覽器未自動彈出安裝視窗，可透過選單手動加入：</p>
      <div class="pwa-step">
        <span class="step-num">1</span>
        <div>點擊 Chrome 右上角的 <strong>「⋮」選單按鈕</strong></div>
      </div>
      <div class="pwa-step">
        <span class="step-num">2</span>
        <div>點選 <strong>「安裝應用程式」</strong> 或 <strong>「加到主畫面」</strong></div>
      </div>
      <div class="pwa-step">
        <span class="step-num">3</span>
        <div>按下 <strong>「安裝」</strong>，桌面就會出現專屬 APP 圖示！</div>
      </div>
    `;
  } else {
    modalTitle.textContent = "💻 Windows 電腦建立桌面捷徑";
    copyBtn.style.display = "none";
    modalBody.innerHTML = `
      <p>在 Windows 的 Chrome 或 Edge 瀏覽器中，透過以下任一方式即可建立桌面捷徑：</p>
      <div class="pwa-step">
        <span class="step-num">1</span>
        <div><strong>最快速拖曳法：</strong>把瀏覽器視窗稍微縮小，直接用滑鼠按住網址列最左側的 <strong>鎖頭（或網頁小圖示）</strong>，拖曳到 Windows 桌面放開即可！</div>
      </div>
      <div class="pwa-step">
        <span class="step-num">2</span>
        <div><strong>獨立視窗 APP 法：</strong>點擊網址列最右側的 <strong>「安裝」圖示</strong>，或點右上角 <strong>「⋮ / ⋯」選單</strong> → <strong>「投放、儲存及分享」→「建立捷徑」</strong>（Edge 為「應用程式」→「將此網站安裝為應用程式」）。</div>
      </div>
    `;
  }

  modal.classList.add("open");
}

function closePwaGuideModal() {
  const modal = document.getElementById("pwaGuideModal");
  if (modal) modal.classList.remove("open");
}

function copyCurrentUrl() {
  const url = window.location.href;
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(url).then(() => {
      const btn = document.getElementById("copyUrlBtn");
      if (btn) btn.textContent = "✅ 已複製網址！請貼到 Safari / Chrome 開啟";
    });
  } else {
    prompt("請長按複製以下網址，並貼到 Safari 或 Chrome 開啟：", url);
  }
}

// =========================================================
// 數據統計輔助
// =========================================================
function logEvent(action, extra = "") {
  if (typeof window.trackUsage === "function" && STORIES[currentStoryIdx]) {
    const storyTitle = STORIES[currentStoryIdx].title;
    const sceneNames = ["第一幕", "第二幕", "第三幕"];
    window.trackUsage(action, storyTitle, sceneNames[currentSceneIdx] || "第一幕", extra);
  }
}

// =========================================================
// 音訊播放事件（真人音檔純播放，不連動字幕高亮）
// =========================================================
function formatTimeMMSS(sec) {
  if (!sec || !isFinite(sec) || sec < 0) return "00:00";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

sharedAudio.addEventListener("loadedmetadata", () => {
  if (isPlayingRealVoice) {
    document.getElementById("fullTotalTime").textContent = formatTimeMMSS(sharedAudio.duration);
  }
});

sharedAudio.addEventListener("ended", () => {
  clearSentenceHighlight();
  if (isPlayingRealVoice) {
    isPlayingRealVoice = false;
    updateFullAudioUI(0, sharedAudio.duration || 0);
    return;
  }
  if (currentOnEnded) {
    const cb = currentOnEnded;
    currentOnEnded = null;
    cb();
  }
});

sharedAudio.addEventListener("timeupdate", () => {
  if (sharedAudio.paused || sharedAudio.ended) return;

  if (isPlayingRealVoice) {
    updateFullAudioUI(sharedAudio.currentTime, sharedAudio.duration);
  } else {
    updateSentenceSync();
  }
});

function updateFullAudioUI(currentSec, totalSec) {
  const playBtn = document.getElementById("fullAudioPlayBtn");
  const curEl = document.getElementById("fullCurrentTime");
  const totEl = document.getElementById("fullTotalTime");
  const slider = document.getElementById("fullProgressSlider");

  if (playBtn) {
    playBtn.textContent = (isPlayingRealVoice && !sharedAudio.paused)
      ? "⏸️ 暫停真人音檔"
      : "🎧 真人音檔播放";
    playBtn.classList.toggle("playing", isPlayingRealVoice && !sharedAudio.paused);
  }
  if (curEl) curEl.textContent = formatTimeMMSS(currentSec);
  if (totEl && totalSec && isFinite(totalSec)) {
    totEl.textContent = formatTimeMMSS(totalSec);
  }
  if (slider && totalSec && isFinite(totalSec) && totalSec > 0) {
    slider.value = ((currentSec / totalSec) * 100).toFixed(1);
  }
}

function clearSentenceHighlight() {
  lastActiveSentIdx = -1;
  document.querySelectorAll(".sentence-line.active").forEach(el => {
    el.classList.remove("active");
  });
}

function highlightSentenceByLocalTime(sentences, localTime, scale) {
  if (!sentences.length) return;
  const estSceneEnd = sentences[sentences.length - 1].end + 0.35;

  let activeSentIdx = -1;
  for (let i = 0; i < sentences.length; i++) {
    const sStart = sentences[i].start * scale;
    const sEnd = (i < sentences.length - 1 ? sentences[i + 1].start : estSceneEnd) * scale;
    if (localTime >= sStart && localTime < sEnd) {
      activeSentIdx = i;
      break;
    }
  }

  if (activeSentIdx === -1 && localTime >= sentences[sentences.length - 1].start * scale) {
    activeSentIdx = sentences.length - 1;
  }

  if (activeSentIdx !== lastActiveSentIdx) {
    lastActiveSentIdx = activeSentIdx;
    const sentEls = document.querySelectorAll(".sentence-line");
    sentEls.forEach((el, idx) => {
      el.classList.toggle("active", idx === activeSentIdx);
    });

    if (activeSentIdx !== -1 && sentEls[activeSentIdx]) {
      const activeSentEl = sentEls[activeSentIdx];
      const readingBox = document.querySelector(".reading-box");
      if (readingBox && readingBox.scrollHeight > readingBox.clientHeight) {
        const targetTop = activeSentEl.offsetTop - readingBox.offsetTop - (readingBox.clientHeight * 0.35);
        readingBox.scrollTo({ top: Math.max(0, targetTop), behavior: "smooth" });
      }
    }
  }
}

function updateSentenceSync() {
  const story = STORIES[currentStoryIdx];
  if (!story) return;
  const scene = story.scenes[currentSceneIdx];
  const sentences = scene.sentences || [];
  if (!sentences.length) return;

  const currentTime = sharedAudio.currentTime;
  const actualDuration = sharedAudio.duration;
  const estimatedTotal = sentences[sentences.length - 1].end + 0.35;

  const scale = (actualDuration && isFinite(actualDuration) && actualDuration > 0)
    ? (actualDuration / estimatedTotal)
    : 1.0;

  highlightSentenceByLocalTime(sentences, currentTime, scale);
}

// =========================================================
// 真人音檔純播放控制（Lyndsey 女聲完整 MP3）
// =========================================================
function toggleRealVoiceAudio() {
  const story = STORIES[currentStoryIdx];
  if (!story || !story.fullAudio) return;

  if (isPlayingRealVoice && sharedAudio.src.includes(story.fullAudio)) {
    if (sharedAudio.paused) {
      sharedAudio.playbackRate = speechRate;
      sharedAudio.play();
      updateFullAudioUI(sharedAudio.currentTime, sharedAudio.duration);
    } else {
      sharedAudio.pause();
      updateFullAudioUI(sharedAudio.currentTime, sharedAudio.duration);
    }
    return;
  }

  stopAudio();
  isPlayingRealVoice = true;
  clearSentenceHighlight();

  sharedAudio.src = story.fullAudio;
  sharedAudio.playbackRate = speechRate;
  updateFullAudioUI(0, 0);

  sharedAudio.play().then(() => {
    updateFullAudioUI(0, sharedAudio.duration);
    logEvent("播放真人音檔", `${speechRate}x`);
  }).catch(() => {
    isPlayingRealVoice = false;
    updateFullAudioUI(0, 0);
    alert("找不到真人音檔（請確認 audio 資料夾內已放入 full_story1~3.mp3）。");
  });
}

function seekRealVoiceAudio(percentVal) {
  const story = STORIES[currentStoryIdx];
  if (!story || !story.fullAudio) return;

  const pct = parseFloat(percentVal) / 100;
  if (!isPlayingRealVoice || !sharedAudio.src.includes(story.fullAudio)) {
    stopAudio();
    isPlayingRealVoice = true;
    clearSentenceHighlight();
    sharedAudio.src = story.fullAudio;
    sharedAudio.playbackRate = speechRate;
    sharedAudio.addEventListener("loadedmetadata", () => {
      if (sharedAudio.duration && isFinite(sharedAudio.duration)) {
        sharedAudio.currentTime = sharedAudio.duration * pct;
      }
      sharedAudio.play();
    }, { once: true });
    sharedAudio.load();
    return;
  }

  if (sharedAudio.duration && isFinite(sharedAudio.duration)) {
    sharedAudio.currentTime = sharedAudio.duration * pct;
    updateFullAudioUI(sharedAudio.currentTime, sharedAudio.duration);
  }
}

// =========================================================
// 畫面渲染與單字點擊
// =========================================================
function formatSentenceHTML(sentenceRawText) {
  return sentenceRawText.replace(/\{([^}]+)\}/g, (match, word) => {
    const escapedWord = word.replace(/'/g, "\\'");
    return `<span class="vocab-word" title="點擊聽單字發音" onclick="event.stopPropagation(); speakWord('${escapedWord}')">${word}</span>`;
  });
}

function renderView(resetScroll = true) {
  if (!STORIES.length) return;
  const story = STORIES[currentStoryIdx];
  const scene = story.scenes[currentSceneIdx];

  const tabBtns = document.querySelectorAll(".tab-btn");
  tabBtns.forEach((btn, idx) => {
    const isActive = idx === currentStoryIdx;
    btn.classList.toggle("active", isActive);
    if (isActive && btn.scrollIntoView) {
      btn.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" });
    }
  });

  document.querySelectorAll(".scene-pill").forEach((pill, idx) => {
    pill.textContent = story.scenes[idx].pill;
    pill.classList.toggle("active", idx === currentSceneIdx);
  });

  document.getElementById("storyTitle").textContent = story.title;
  document.getElementById("storySubtitle").textContent = story.subtitle;
  document.getElementById("sceneImage").src = scene.image;
  document.getElementById("sceneLabel").textContent = scene.caption;

  const fullTitleEl = document.getElementById("fullAudioTitle");
  if (fullTitleEl) {
    fullTitleEl.textContent = `${story.fullAudioLabel || "真人音檔示範"}｜全篇純音檔播放（可自由翻頁對照）`;
  }

  const sentences = scene.sentences || [];
  let sentencesHTML = "";
  if (sentences.length > 0) {
    sentencesHTML = sentences.map((sObj, sIdx) => {
      const innerHTML = formatSentenceHTML(sObj.text);
      return `<span class="sentence-line" data-sent-idx="${sIdx}" title="點擊從這一句開始聽示範" onclick="playFromSentence(${sIdx})">${innerHTML}</span>`;
    }).join(" ");
  } else {
    sentencesHTML = formatSentenceHTML(scene.en);
  }

  document.getElementById("englishText").innerHTML = sentencesHTML;
  document.getElementById("chineseText").textContent = scene.zh;
  document.getElementById("coachingTip").textContent = scene.tip;

  if (resetScroll) {
    const readingBox = document.querySelector(".reading-box");
    if (readingBox) readingBox.scrollTop = 0;
  }
}

function handleImgError(imgEl) {
  imgEl.onerror = null;
  const simpleBg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="450" viewBox="0 0 800 450"><rect width="800" height="450" fill="#efe6d5"/></svg>`;
  imgEl.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(simpleBg);
}

function selectStory(idx) {
  stopAudio();
  currentStoryIdx = idx;
  currentSceneIdx = 0;
  document.getElementById("fullTotalTime").textContent = "--:--";
  renderView();
  logEvent("切換故事");
}

function selectScene(idx) {
  if (isPlayingRealVoice) {
    currentSceneIdx = idx;
    renderView();
    logEvent("切換幕次");
    return;
  }

  stopAudio();
  currentSceneIdx = idx;
  renderView();
  logEvent("切換幕次");
}

function prevScene() {
  if (currentSceneIdx > 0) selectScene(currentSceneIdx - 1);
}

function nextScene() {
  if (currentSceneIdx < 2) selectScene(currentSceneIdx + 1);
}

function setRate(rate) {
  speechRate = rate;
  document.getElementById("speedSlow").classList.toggle("active", rate < 1.0);
  document.getElementById("speedNormal").classList.toggle("active", rate === 1.0);
  sharedAudio.playbackRate = speechRate;
  logEvent("調整語速", `${rate}x`);
}

function toggleTranslation() {
  showChinese = !showChinese;
  document.getElementById("chineseText").classList.toggle("hidden", !showChinese);
  document.getElementById("transToggleBtn").textContent = showChinese ? "隱藏中文" : "顯示中文";
}

function playSceneAudio(sceneIdx, onEndedCallback, startAtRatio = 0) {
  const scene = STORIES[currentStoryIdx].scenes[sceneIdx];
  const cleanText = scene.en.replace(/\{|\}/g, "");

  stopAudio(false);
  currentOnEnded = onEndedCallback;

  sharedAudio.src = scene.audio;
  sharedAudio.playbackRate = speechRate;

  const startPlayback = () => {
    if (startAtRatio > 0 && sharedAudio.duration && isFinite(sharedAudio.duration)) {
      sharedAudio.currentTime = sharedAudio.duration * startAtRatio;
    }
    sharedAudio.play().then(() => {
      updateSentenceSync();
    }).catch(() => {
      currentOnEnded = null;
      fallbackTTS(cleanText, onEndedCallback);
    });
  };

  if (startAtRatio > 0) {
    sharedAudio.addEventListener("loadedmetadata", startPlayback, { once: true });
    sharedAudio.load();
  } else {
    startPlayback();
  }
}

function playFromSentence(sentIdx) {
  const story = STORIES[currentStoryIdx];
  const scene = story.scenes[currentSceneIdx];
  const sentences = scene.sentences || [];
  if (!sentences[sentIdx]) {
    playCurrentScene();
    return;
  }

  stopAudio();
  isPlayingFullStory = false;
  updatePlayButtons();
  const estimatedTotal = sentences[sentences.length - 1].end + 0.35;
  const ratio = Math.min(0.95, Math.max(0, sentences[sentIdx].start / estimatedTotal));
  playSceneAudio(currentSceneIdx, null, ratio);
  logEvent("點擊句子播放", `第${sentIdx + 1}句`);
}

function fallbackTTS(text, onEndedCallback) {
  if (!("speechSynthesis" in window)) return;

  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = "en-US";
  utterance.rate = speechRate * 0.92;

  const voices = window.speechSynthesis.getVoices();
  const preferredVoice = voices.find(v =>
    v.lang.includes("en") && (v.name.includes("Natural") || v.name.includes("Google") || v.name.includes("Samantha"))
  );
  if (preferredVoice) utterance.voice = preferredVoice;

  utterance.onend = () => {
    clearSentenceHighlight();
    if (onEndedCallback) onEndedCallback();
  };

  window.speechSynthesis.speak(utterance);
}

function playCurrentScene() {
  isPlayingFullStory = false;
  isPlayingRealVoice = false;
  updateFullAudioUI(0, 0);
  updatePlayButtons();
  playSceneAudio(currentSceneIdx, null, 0);
  logEvent("播放示範", `${speechRate}x`);
}

function playFullStory() {
  isPlayingRealVoice = false;
  updateFullAudioUI(0, 0);
  isPlayingFullStory = true;
  updatePlayButtons();
  currentSceneIdx = 0;
  renderView();
  logEvent("全篇連播", `${speechRate}x`);

  function playNextInSequence(idx) {
    if (!isPlayingFullStory || idx >= 3) {
      isPlayingFullStory = false;
      updatePlayButtons();
      return;
    }
    currentSceneIdx = idx;
    renderView();
    playSceneAudio(idx, () => {
      if (isPlayingFullStory && idx + 1 < 3) {
        setTimeout(() => playNextInSequence(idx + 1), 700);
      } else {
        isPlayingFullStory = false;
        updatePlayButtons();
      }
    }, 0);
  }

  playNextInSequence(0);
}

function stopAudio(resetFullFlag = true) {
  if (resetFullFlag) {
    isPlayingFullStory = false;
    isPlayingRealVoice = false;
    updatePlayButtons();
    updateFullAudioUI(0, 0);
    const slider = document.getElementById("fullProgressSlider");
    if (slider) slider.value = 0;
  }
  currentOnEnded = null;
  clearSentenceHighlight();
  sharedAudio.pause();
  sharedAudio.currentTime = 0;
  if ("speechSynthesis" in window) {
    window.speechSynthesis.cancel();
  }
}

function updatePlayButtons() {
  const playAllBtn = document.getElementById("playAllBtn");
  if (playAllBtn) {
    playAllBtn.textContent = isPlayingFullStory ? "🔄 分幕連播中..." : "▶️ 分幕三幕連播";
  }
}

function speakWord(word) {
  stopAudio();
  logEvent("點聽單字", word);
  if ("speechSynthesis" in window) {
    const u = new SpeechSynthesisUtterance(word);
    u.lang = "en-US";
    u.rate = 0.85;
    window.speechSynthesis.speak(u);
  }
}

// =========================================================
// 學生自主錄音與上傳 Google Drive 雲端硬碟
// =========================================================
async function toggleRecording() {
  const recordBtn = document.getElementById("recordBtn");
  const statusEl = document.getElementById("recordStatus");
  const playRecBtn = document.getElementById("playRecordBtn");
  const uploadDriveBtn = document.getElementById("uploadDriveBtn");
  const progressMsgEl = document.getElementById("uploadProgressMsg");

  if (!isRecording) {
    try {
      stopAudio();
      if (progressMsgEl) progressMsgEl.textContent = "";

      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaRecorder = new MediaRecorder(stream);
      audioChunks = [];

      mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunks.push(e.data);
      };

      mediaRecorder.onstop = () => {
        recordedMimeType = mediaRecorder.mimeType || "audio/mp4";
        recordedBlob = new Blob(audioChunks, { type: recordedMimeType });
        recordedStoryIdx = currentStoryIdx;
        recordedSceneIdx = currentSceneIdx;

        if (recordedAudioUrl) URL.revokeObjectURL(recordedAudioUrl);
        recordedAudioUrl = URL.createObjectURL(recordedBlob);

        playRecBtn.disabled = false;
        uploadDriveBtn.disabled = false;
        uploadDriveBtn.textContent = "☁️ 上傳錄音給老師";
        statusEl.textContent = "錄音完成！可先試聽，填好班級座號姓名後按藍色按鈕上傳。";
        stream.getTracks().forEach(track => track.stop());
        logEvent("完成錄音");
      };

      mediaRecorder.start();
      isRecording = true;
      recordBtn.textContent = "⏹️ 停止錄音";
      recordBtn.classList.add("recording");
      statusEl.textContent = "正在錄音中... 請大聲朗讀課文！";
    } catch (err) {
      statusEl.textContent = "無法存取麥克風（請確認網址為 HTTPS 或已允許權限）。";
    }
  } else {
    mediaRecorder.stop();
    isRecording = false;
    recordBtn.textContent = "● 重新錄音";
    recordBtn.classList.remove("recording");
  }
}

function playRecording() {
  if (!recordedAudioUrl) return;
  stopAudio();
  sharedAudio.src = recordedAudioUrl;
  sharedAudio.playbackRate = 1.0;
  sharedAudio.play();
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const dataUrl = reader.result || "";
      const base64String = dataUrl.split(",")[1];
      resolve(base64String);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

async function uploadRecordingToDrive() {
  if (!recordedBlob || isUploading) return;

  const classInput = document.getElementById("studentClass");
  const seatInput = document.getElementById("studentSeat");
  const nameInput = document.getElementById("studentName");
  const uploadBtn = document.getElementById("uploadDriveBtn");
  const recordBtn = document.getElementById("recordBtn");
  const progressMsgEl = document.getElementById("uploadProgressMsg");
  const statusEl = document.getElementById("recordStatus");

  const studentClass = (classInput?.value || "").trim();
  const studentSeat = (seatInput?.value || "").trim();
  const studentName = (nameInput?.value || "").trim();

  if (!studentClass) {
    alert("請先輸入「班級」（例如：三年甲班）再上傳喔！");
    classInput?.focus();
    return;
  }
  if (!studentSeat) {
    alert("請先輸入「座號」再上傳喔！");
    seatInput?.focus();
    return;
  }
  if (!studentName) {
    alert("請先輸入「學生姓名」再上傳喔！");
    nameInput?.focus();
    return;
  }

  saveStudentInfoToLocal();
  stopAudio();

  isUploading = true;
  uploadBtn.disabled = true;
  recordBtn.disabled = true;
  uploadBtn.textContent = "⏳ 上傳中...";
  progressMsgEl.style.color = "#2563eb";
  progressMsgEl.textContent = "⏳ 正在將錄音傳送到老師的 Google 雲端硬碟，請稍候...";

  try {
    const base64Audio = await blobToBase64(recordedBlob);
    const storyObj = STORIES[recordedStoryIdx] || {};
    const sceneNames = ["第1幕", "第2幕", "第3幕"];

    const payload = {
      studentClass: studentClass,
      studentSeat: studentSeat,
      studentName: studentName,
      storyTitle: storyObj.shortName || storyObj.title || `故事${recordedStoryIdx + 1}`,
      sceneLabel: sceneNames[recordedSceneIdx] || "第1幕",
      mimeType: recordedMimeType,
      audioBase64: base64Audio
    };

    const response = await fetch(GAS_UPLOAD_URL, {
      method: "POST",
      headers: {
        "Content-Type": "text/plain;charset=utf-8"
      },
      body: JSON.stringify(payload)
    });

    const result = await response.json();

    if (result.status === "success") {
      progressMsgEl.style.color = "#15803d";
      progressMsgEl.textContent = `✅ 上傳成功！檔名：${result.fileName}`;
      statusEl.textContent = "🎉 太棒了！老師已經收到你的朗讀錄音囉！";
      uploadBtn.textContent = "✅ 已上傳給老師";
      logEvent("上傳雲端成功", `${studentClass}_${studentSeat}_${studentName}`);
    } else {
      throw new Error(result.message || "伺服器回傳失敗");
    }
  } catch (err) {
    progressMsgEl.style.color = "#dc2626";
    progressMsgEl.textContent = `❌ 上傳失敗：${err.message || "請檢查網路連線後再試一次"}`;
    uploadBtn.disabled = false;
    uploadBtn.textContent = "☁️ 重新上傳給老師";
    logEvent("上傳雲端失敗", err.message || "");
  } finally {
    isUploading = false;
    recordBtn.disabled = false;
  }
}

// =========================================================
// 左右滑動手勢切換幕次
// =========================================================
(function enableSwipeGesture() {
  const swipeEl = document.getElementById("swipeArea");
  if (!swipeEl) return;
  let touchStartX = 0;
  let touchStartY = 0;

  swipeEl.addEventListener("touchstart", (e) => {
    touchStartX = e.changedTouches[0].screenX;
    touchStartY = e.changedTouches[0].screenY;
  }, { passive: true });

  swipeEl.addEventListener("touchend", (e) => {
    const dx = e.changedTouches[0].screenX - touchStartX;
    const dy = e.changedTouches[0].screenY - touchStartY;
    if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) {
      if (dx < 0) {
        nextScene();
      } else {
        prevScene();
      }
    }
  }, { passive: true });
})();

if ("speechSynthesis" in window) {
  window.speechSynthesis.onvoiceschanged = () => {};
}

initStudentInfo();
initPwaBanner();
renderView();
