/* مشغّل العرض السينمائي في صفحة الهبوط — بلا فيديو، حركة CSS فقط. */
"use strict";

(function () {
  var cinema = document.getElementById("cinema");
  if (!cinema) return;

  var titleEl = document.getElementById("cine-title");
  var subEl = document.getElementById("cine-sub");
  var capEl = document.getElementById("cine-caption-text");
  var barEl = document.getElementById("cine-bar");
  var timeEl = document.getElementById("cine-time");
  var playBtn = document.getElementById("cine-play");
  var phone = document.getElementById("cine-phone");
  var scenes = Array.prototype.slice.call(cinema.querySelectorAll(".cs"));
  var chapters = Array.prototype.slice.call(cinema.querySelectorAll("#cine-chapters button"));

  var SCENES = [
    { label: "البداية", title: "دورتك في لمحة", sub: "يومك الحالي، آخر دورة، وما يحتاج انتباهك — في شاشة واحدة.", cap: "دورتك في لمحة" },
    { label: "سجل اليوم", title: "سجّلي يومك في ثوانٍ", sub: "أسئلة سريعة عن النزيف والألم والمزاج، بحفظ تلقائي.", cap: "سجل اليوم السريع" },
    { label: "الأعراض", title: "أعراضك في مكان واحد", sub: "اختاري ما تشعرين به، وشوفي تكراره على مدار الشهور.", cap: "الأعراض وتكرارها" },
    { label: "الرؤى", title: "رؤى واضحة بلا تعقيد", sub: "متوسط الدورة والانتظام والموعد القادم، بلغة مفهومة.", cap: "الرؤى والملخص" },
    { label: "المساعد", title: "مساعد ينبّهك للخطر", sub: "علامات الخطر تظهر فورًا مع رقم الإسعاف، بلا انتظار.", cap: "تنبيه علامات الخطر" },
    { label: "الخصوصية", title: "خصوصية كاملة", sub: "قفل بـ PIN، وضع تمويه، وبيانات مشفّرة على الخادم.", cap: "قفل وخصوصية" }
  ];

  var STEP_MS = 4000;
  var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var index = -1;
  var timer = null;
  var startedAt = 0;
  var elapsed = 0;
  var playing = false;
  var ticker = null;

  function setText(el, text) {
    if (!el) return;
    el.classList.add("cine-in");
    window.setTimeout(function () {
      el.textContent = text;
      el.classList.remove("cine-in");
    }, 140);
  }

  function render(i) {
    if (i === index) return;
    index = i;
    scenes.forEach(function (scene) {
      scene.setAttribute("data-active", Number(scene.getAttribute("data-scene")) === i ? "1" : "0");
    });
    chapters.forEach(function (btn, k) {
      btn.setAttribute("aria-current", String(k === i));
    });
    var s = SCENES[i];
    if (s) {
      setText(titleEl, s.title);
      setText(subEl, s.sub);
      if (capEl) capEl.textContent = s.cap;
    }
    // حركة كاميرا خفيفة: ميل بسيط حسب المشهد.
    if (phone && !reduceMotion) {
      var tilt = [-9, -6, -11, -7, -10, -8][i] || -9;
      phone.style.transform = "rotateY(" + tilt + "deg) rotateX(3deg)";
    }
  }

  function fmt(ms) {
    var total = Math.floor(ms / 1000);
    return Math.floor(total / 60) + ":" + String(total % 60).padStart(2, "0");
  }

  function paintProgress() {
    var pct = Math.min(1, elapsed / (STEP_MS * SCENES.length));
    barEl.style.width = (pct * 100).toFixed(2) + "%";
    timeEl.textContent = fmt(elapsed);
    if (playing) {
      var next = Math.min(SCENES.length - 1, Math.floor(elapsed / STEP_MS));
      if (next !== index) render(next);
      if (elapsed >= STEP_MS * SCENES.length) {
        elapsed = 0;
        render(0);
        startedAt = performance.now();
      }
    }
  }

  function startTicker() {
    if (ticker) return;
    ticker = window.setInterval(function () {
      if (!playing) return;
      elapsed = (performance.now() - startedAt);
      paintProgress();
    }, 200);
  }

  function play() {
    if (reduceMotion) {
      render(0);
      barEl.style.width = "100%";
      timeEl.textContent = fmt(STEP_MS * SCENES.length);
      return;
    }
    playing = true;
    playBtn.textContent = "❚❚";
    playBtn.setAttribute("aria-pressed", "true");
    startedAt = performance.now() - elapsed;
    startTicker();
  }

  function pause() {
    playing = false;
    playBtn.textContent = "▶";
    playBtn.setAttribute("aria-pressed", "false");
    elapsed = Math.min(elapsed, STEP_MS * SCENES.length);
  }

  function goTo(i, autoPlay) {
    elapsed = i * STEP_MS;
    render(i);
    paintProgress();
    if (autoPlay !== false) { startedAt = performance.now() - elapsed; play(); }
  }

  playBtn.addEventListener("click", function () {
    if (playing) pause(); else play();
  });

  chapters.forEach(function (btn) {
    btn.addEventListener("click", function () {
      goTo(Number(btn.getAttribute("data-go")));
    });
  });

  // يبدأ عند ظهور القسم في الشاشة، ويتوقف عند خروجه (توفير للمعالج).
  if ("IntersectionObserver" in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          if (!playing && elapsed === 0) play();
        } else if (playing) {
          pause();
        }
      });
    }, { threshold: 0.35 });
    io.observe(cinema);
  } else {
    play();
  }

  // ميل لطيف مع مؤشر الماوس (سطح المكتب فقط، بتحديث واحد لكل إطار).
  if (!reduceMotion && window.matchMedia("(hover: hover)").matches) {
    var raf = 0;
    cinema.addEventListener("mousemove", function (e) {
      if (raf) return;
      raf = requestAnimationFrame(function () {
        raf = 0;
        var box = cinema.getBoundingClientRect();
        var dx = (e.clientX - box.left) / box.width - 0.5;
        var dy = (e.clientY - box.top) / box.height - 0.5;
        if (phone) {
          phone.style.transform = "rotateY(" + (-9 - dx * 8) + "deg) rotateX(" + (3 + dy * 5) + "deg) translateY(" + (dy * -4) + "px)";
        }
      });
    });
  }

  render(0);
  paintProgress();
})();
