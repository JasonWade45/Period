/* eslint-disable */
(function () {
      var video = document.getElementById("demo-video");
      if (!video) return;
      var fallback = document.getElementById("demo-fallback");
      video.addEventListener("error", function () { if (fallback) fallback.hidden = false; }, true);
      // لو الملف غير موجود، نظهر الرابط البديل بدل مساحة سوداء.
      fetch(video.currentSrc || "media/demo.mp4", { method: "HEAD" })
        .then(function (r) { if (!r.ok && fallback) fallback.hidden = false; })
        .catch(function () { if (fallback) fallback.hidden = false; });
    })();
