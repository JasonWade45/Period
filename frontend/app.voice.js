/* ==================== Voice chat (AI) ==================== */
let voiceOpen = false;
let voiceListening = false;
let voiceRecognizer = null;
let voiceAudioCtx = null;
let voiceAnalyser = null;
let voiceMicStream = null;
let voiceRaf = null;
let voiceAmplitude = 0;

function toggleVoiceChat() {
  const el = document.getElementById("voice-chat");
  if (!el) return;
  voiceOpen = !voiceOpen;
  el.hidden = !voiceOpen;
  if (voiceOpen) {
    initVoiceCore();
    setVoiceStatus(i18nText("ui.voice.idle", "اضغطي للتحدث"));
  } else {
    voiceStop();
  }
}

function setVoiceStatus(t) {
  const el = document.getElementById("voice-status");
  if (el) el.textContent = t;
}
function setVoiceTranscript(t) {
  const el = document.getElementById("voice-transcript");
  if (el) el.textContent = t || "";
}

function initVoiceCore() {
  const canvas = document.getElementById("voice-core");
  if (!canvas || canvas._init) return;
  canvas._init = true;
  const ctx = canvas.getContext("2d");
  const size = 240;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = size * dpr;
  canvas.height = size * dpr;
  canvas.style.width = size + "px";
  canvas.style.height = size + "px";
  ctx.scale(dpr, dpr);
  const cx = size / 2, cy = size / 2;
  let smooth = 0, t = 0;
  function draw() {
    voiceRaf = requestAnimationFrame(draw);
    t += 0.016;
    smooth += (voiceAmplitude - smooth) * 0.12;
    const amp = Math.max(0, smooth);
    const breathe = (Math.sin(t * 0.9) + 1) / 2;
    ctx.clearRect(0, 0, size, size);

    // soft outer halo (rose into sage)
    const halo = ctx.createRadialGradient(cx, cy, 8, cx, cy, 112 + amp * 20);
    halo.addColorStop(0, "rgba(201, 141, 136, 0.20)");
    halo.addColorStop(0.55, "rgba(143, 168, 160, 0.10)");
    halo.addColorStop(1, "rgba(201, 141, 136, 0)");
    ctx.beginPath();
    ctx.arc(cx, cy, 112 + amp * 20, 0, Math.PI * 2);
    ctx.fillStyle = halo;
    ctx.fill();

    // slow breathing rings
    for (let i = 0; i < 3; i++) {
      const phase = (t * 0.28 + i / 3) % 1;
      const r = 50 + phase * 50 + amp * 24;
      const a = (1 - phase) * (0.20 + amp * 0.20);
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(201, 141, 136, ${a})`;
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }

    // calm core orb
    const r = 40 + breathe * 3 + amp * 15;
    const grad = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.4, r * 0.15, cx, cy, r);
    grad.addColorStop(0, "#fdf6f3");
    grad.addColorStop(0.45, "#e9bdb6");
    grad.addColorStop(0.8, "#c98d88");
    grad.addColorStop(1, "#b57a75");
    ctx.save();
    ctx.shadowColor = "rgba(201, 141, 136, 0.35)";
    ctx.shadowBlur = 26 + amp * 26;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.restore();

    // soft top-left highlight
    const hi = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.42, 2, cx - r * 0.3, cy - r * 0.42, r * 0.7);
    hi.addColorStop(0, "rgba(255, 255, 255, 0.5)");
    hi.addColorStop(1, "rgba(255, 255, 255, 0)");
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = hi;
    ctx.fill();

    // slow orbiting speck
    const ang = t * 0.55;
    const ox = cx + Math.cos(ang) * (r + 16);
    const oy = cy + Math.sin(ang) * (r + 16) * 0.9;
    ctx.beginPath();
    ctx.arc(ox, oy, 2.2 + amp * 2, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(143, 168, 160, 0.65)";
    ctx.fill();
  }
  draw();
}

async function voiceToggleListen() {
  if (voiceListening) { voiceStop(); return; }
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) {
    setVoiceStatus(i18nText("ui.voice.unsupported", "المتصفح لا يدعم التعرف على الصوت"));
    return;
  }
  // mic stream for amplitude
  try {
    voiceMicStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    voiceAudioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const src = voiceAudioCtx.createMediaStreamSource(voiceMicStream);
    voiceAnalyser = voiceAudioCtx.createAnalyser();
    voiceAnalyser.fftSize = 256;
    src.connect(voiceAnalyser);
  } catch (e) {
    setVoiceStatus(i18nText("ui.voice.mic_denied", "تعذّر الوصول للميكروفون"));
    return;
  }
  // amplitude loop
  const data = new Uint8Array(voiceAnalyser.frequencyBinCount);
  function ampLoop() {
    if (!voiceListening) return;
    voiceAnalyser.getByteFrequencyData(data);
    let sum = 0; for (let i = 0; i < data.length; i++) sum += data[i];
    voiceAmplitude = Math.min(1, (sum / data.length) / 128);
    requestAnimationFrame(ampLoop);
  }

  voiceRecognizer = new SR();
  voiceRecognizer.lang = (currentLocale && currentLocale() === "en") ? "en-US" : "ar-SA";
  voiceRecognizer.interimResults = true;
  voiceRecognizer.continuous = false;
  let finalText = "";
  voiceRecognizer.onresult = (e) => {
    let interim = "";
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const t = e.results[i][0].transcript;
      if (e.results[i].isFinal) finalText += t + " ";
      else interim += t;
    }
    setVoiceTranscript(finalText + interim);
  };
  voiceRecognizer.onend = async () => {
    voiceListening = false;
    document.getElementById("voice-listen-btn").disabled = false;
    voiceAmplitude = 0;
    // stop mic
    if (voiceMicStream) { voiceMicStream.getTracks().forEach(t => t.stop()); voiceMicStream = null; }
    if (voiceAudioCtx) { try { voiceAudioCtx.close(); } catch (e) {} voiceAudioCtx = null; }
    if (finalText.trim()) {
      setVoiceStatus(i18nText("ui.voice.thinking", "أفكر..."));
      await voiceAsk(finalText.trim());
    } else {
      setVoiceStatus(i18nText("ui.voice.idle", "اضغطي للتحدث"));
    }
  };
  voiceRecognizer.onerror = (e) => {
    setVoiceStatus(i18nText("ui.voice.error", "خطأ في التعرف على الصوت"));
  };

  voiceListening = true;
  document.getElementById("voice-listen-btn").disabled = true;
  setVoiceStatus(i18nText("ui.voice.listening", "أسمعك..."));
  setVoiceTranscript("");
  finalText = "";
  ampLoop();
  try { voiceRecognizer.start(); } catch (e) { voiceListening = false; }
}

async function voiceAsk(text) {
  try {
    const settings = (typeof readSettingsForm === "function") ? readSettingsForm() : {};
    const data = await api("/v1/chat", "POST", {
      message: text,
      mode: "chat",
      user_key: (typeof deviceKey === "function") ? deviceKey() : "",
      country_code: settings.country_code || "EG",
      user_context: settings,
      history: [],
    });
    const answer = (data && (data.answer || data.overview)) || i18nText("ui.voice.no_answer", "لا توجد إجابة");
    setVoiceTranscript(answer);
    setVoiceStatus(i18nText("ui.voice.speaking", "أجيب..."));
    voiceSpeak(answer);
  } catch (e) {
    setVoiceTranscript((i18nText("ui.server_error", "تعذّر الاتصال")) + ": " + e.message);
    setVoiceStatus(i18nText("ui.voice.idle", "اضغطي للتحدث"));
  }
}

function voiceSpeak(text) {
  if (!("speechSynthesis" in window)) {
    setVoiceStatus(i18nText("ui.voice.idle", "اضغطي للتحدث"));
    return;
  }
  const u = new SpeechSynthesisUtterance(text);
  u.lang = (typeof currentLocale === "function" && currentLocale() === "en") ? "en-US" : "ar-SA";
  // pick an Arabic voice if available
  const voices = window.speechSynthesis.getVoices();
  const arVoice = voices.find(v => v.lang && v.lang.toLowerCase().startsWith("ar"));
  if (arVoice) u.voice = arVoice;
  u.rate = 0.95;
  u.onend = () => setVoiceStatus(i18nText("ui.voice.idle", "اضغطي للتحدث"));
  u.onerror = () => setVoiceStatus(i18nText("ui.voice.idle", "اضغطي للتحدث"));
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(u);
}

function voiceStop() {
  voiceListening = false;
  voiceAmplitude = 0;
  if (voiceRecognizer) { try { voiceRecognizer.stop(); } catch (e) {} voiceRecognizer = null; }
  if (voiceMicStream) { voiceMicStream.getTracks().forEach(t => t.stop()); voiceMicStream = null; }
  if (voiceAudioCtx) { try { voiceAudioCtx.close(); } catch (e) {} voiceAudioCtx = null; }
  if ("speechSynthesis" in window) window.speechSynthesis.cancel();
  document.getElementById("voice-listen-btn").disabled = false;
  setVoiceStatus(i18nText("ui.voice.idle", "اضغطي للتحدث"));
}
