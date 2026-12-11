/* eslint-disable */
(function () {
      "use strict";

      var ACCESS_TOKEN_KEY = "cyclecare.access_token";
      var REFRESH_TOKEN_KEY = "cyclecare.refresh_token";
      var AUTH_USER_KEY = "cyclecare.auth_user";

      var AVATAR_COLORS = ["#ef5f8b", "#9b7bff", "#3fb6a8", "#e0a13c"];
      var mode = "register";

      var form = document.getElementById("auth-form");
      var msg = document.getElementById("msg");
      var submitBtn = document.getElementById("submit-btn");
      var usernameEl = document.getElementById("username");
      var passwordEl = document.getElementById("password");
      var displayEl = document.getElementById("display-name");

      function showMsg(text, kind) {
        msg.textContent = text;
        msg.className = "msg " + (kind || "error");
      }

      function hidden(el, value) { if (el) el.hidden = value; }

      function setMode(next) {
        mode = next === "login" ? "login" : "register";
        var isReg = mode === "register";
        document.getElementById("tab-register").setAttribute("aria-selected", String(isReg));
        document.getElementById("tab-login").setAttribute("aria-selected", String(!isReg));
        document.getElementById("page-title").textContent = isReg ? "إنشاء حساب جديد" : "تسجيل الدخول";
        document.getElementById("page-sub").textContent = isReg
          ? "احفظي دوراتكِ وأعراضكِ، وتابعي من أي جهاز."
          : "ادخلي لمتابعة دوراتكِ وبياناتكِ المحفوظة.";
        submitBtn.textContent = isReg ? "إنشاء الحساب" : "دخول";
        document.getElementById("user-label").textContent = isReg ? "اسم المستخدمة" : "اسم المستخدمة أو البريد الإلكتروني";
        hidden(document.getElementById("name-wrap"), !isReg);
        hidden(document.getElementById("migrate-wrap"), !isReg);
        passwordEl.setAttribute("autocomplete", isReg ? "new-password" : "current-password");
        msg.className = "msg";
        msg.textContent = "";
        document.getElementById("foot-switch").innerHTML = isReg
          ? 'عندكِ حساب؟ <a href="#login" id="switch-link">سجّلي الدخول</a>'
          : 'لسه معندكِ حساب؟ <a href="#register" id="switch-link">أنشئي حسابًا</a>';
        document.getElementById("switch-link").addEventListener("click", function (e) {
          e.preventDefault();
          setMode(isReg ? "login" : "register");
        });
        if (history.replaceState) history.replaceState(null, "", isReg ? location.pathname : "#login");
      }

      function friendlyError(status, detail) {
        var code = String(detail || "");
        if (code.indexOf("username_taken") !== -1) {
          return "الاسم محجوز بالفعل. جرّبي اسمًا آخر، أو سجّلي الدخول لو الاسم ده بتاعكِ.";
        }
        if (code.indexOf("username_length") !== -1) return "اسم المستخدمة لازم 3 حروف على الأقل.";
        if (code.indexOf("password_length") !== -1) return "كلمة المرور لازم 6 حروف على الأقل.";
        if (code.indexOf("invalid_credentials") !== -1 || status === 401) {
          return "الاسم أو كلمة المرور غير صحيحة. تأكدي من الاتنين وجرّبي تاني.";
        }
        if (status === 429) return "محاولات كثيرة في وقت قصير. استني دقيقة وجرّبي تاني.";
        if (status >= 500) return "حصل خطأ في السيرفر. جرّبي تاني بعد شوية.";
        return "تعذّر إتمام الطلب. تحققي من البيانات وجرّبي تاني.";
      }

      async function submit(e) {
        if (e) e.preventDefault();
        var username = usernameEl.value.trim();
        var password = passwordEl.value;
        if (username.length < 3) { showMsg("اسم المستخدمة لازم 3 حروف على الأقل."); usernameEl.focus(); return; }
        if (password.length < 6) { showMsg("كلمة المرور لازم 6 حروف على الأقل."); passwordEl.focus(); return; }

        submitBtn.disabled = true;
        var oldLabel = submitBtn.textContent;
        submitBtn.textContent = "جارٍ التنفيذ…";
        try {
          var isReg = mode === "register";
          var payload = { username: username, password: password };
          if (isReg) {
            payload.migrate_user_key = null;
            var dn = displayEl.value.trim();
            if (dn) payload.display_name = dn;
          }
          var res = await fetch(isReg ? "/v1/auth/register" : "/v1/auth/login", {
            method: "POST",
            headers: { "Content-Type": "application/json", "Accept-Language": "ar" },
            body: JSON.stringify(payload),
          });
          var data = null;
          try { data = await res.json(); } catch (_) { data = null; }
          if (!res.ok) {
            showMsg(friendlyError(res.status, data && data.detail));
            return;
          }
          localStorage.setItem(ACCESS_TOKEN_KEY, data.access_token);
          localStorage.setItem(REFRESH_TOKEN_KEY, data.refresh_token);
          if (data.user) localStorage.setItem(AUTH_USER_KEY, JSON.stringify(data.user));
          showMsg("تم بنجاح. جارٍ تحويلكِ للتطبيق…", "ok");
          location.href = "/index.html";
        } catch (err) {
          showMsg("تعذّر الاتصال بالسيرفر. تأكدي من الإنترنت وجرّبي تاني.");
        } finally {
          submitBtn.disabled = false;
          submitBtn.textContent = oldLabel;
        }
      }

      document.getElementById("tab-register").addEventListener("click", function () { setMode("register"); });
      document.getElementById("tab-login").addEventListener("click", function () { setMode("login"); });
      form.addEventListener("submit", submit);
      setMode(location.hash === "#login" ? "login" : "register");
      usernameEl.focus();
    })();
