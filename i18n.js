(function () {
  "use strict";

  const supported = ["ja", "en", "ko"];
  const locales = window.I18N_LOCALES || {};
  const STORE_KEY = "chara-theater.locale";

  /* localStorage が使えない環境(ブラウザの設定・プライベートモードなど)でも、ここで落ちてアプリ全体が止まらないようにする */
  const storage = {
    get() { try { return localStorage.getItem(STORE_KEY); } catch (_) { return null; } },
    set(value) { try { localStorage.setItem(STORE_KEY, value); } catch (_) { /* 保存できなくても動作は続ける */ } }
  };

  const params = new URLSearchParams(location.search);
  const queryLocale = params.get("lang");
  const stored = supported.includes(queryLocale) ? queryLocale : storage.get();
  const browser = (navigator.language || "ja").slice(0, 2);
  let locale = supported.includes(stored) ? stored : (supported.includes(browser) ? browser : "ja");

  function resolve(key) {
    return locales[locale]?.[key] ?? locales.ja?.[key] ?? key;
  }

  function interpolate(text, params) {
    return Object.entries(params || {}).reduce(
      (value, [name, replacement]) => value.replaceAll("{" + name + "}", String(replacement)),
      text
    );
  }

  function t(key, params) {
    return interpolate(resolve(key), params);
  }

  /* 「訳 → 日本語」の逆引き表は、最初に1回だけ作って使い回す(翻訳のたびに作り直さない) */
  let reverseMaps = null;
  function getReverseMaps() {
    if (reverseMaps) return reverseMaps;
    reverseMaps = {};
    for (const lang of supported) {
      if (!locales[lang]?.__text) continue;
      reverseMaps[lang] = new Map();
      for (const [jaText, translated] of Object.entries(locales[lang].__text)) {
        reverseMaps[lang].set(translated, jaText);
      }
    }
    return reverseMaps;
  }

  function translateText(root) {
    const textMap = locales[locale]?.__text || {};
    const reverse = getReverseMaps();

    const translatedFor = (value) => {
      if (textMap[value]) return textMap[value];
      for (const lang of supported) {
        const jaText = reverse[lang]?.get(value);
        if (jaText) return textMap[jaText] || jaText;
      }
      return null;
    };

    const visit = (node) => {
      if (node.shadowRoot) visit(node.shadowRoot);
      const walker = node.ownerDocument
        ? node.ownerDocument.createTreeWalker(node, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT)
        : document.createTreeWalker(node, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
      let current;
      while ((current = walker.nextNode())) {
        const userContent = current.nodeType === Node.TEXT_NODE
          ? current.parentElement?.closest("[data-no-i18n]")
          : current.closest?.("[data-no-i18n]");
        if (userContent) continue;
        if (current.nodeType === Node.TEXT_NODE) {
          const value = current.data.trim();
          if (value) {
            const translated = translatedFor(value);
            if (translated && translated !== value) {
              /* 関数で渡す: 訳文に「$&」などが入っていても、特殊な置換として扱われないようにする */
              current.data = current.data.replace(value, () => translated);
            }
          }
        } else {
          const title = current.getAttribute?.("title");
          const placeholder = current.getAttribute?.("placeholder");
          const translatedTitle = title && translatedFor(title);
          const translatedPlaceholder = placeholder && translatedFor(placeholder);
          if (!current.hasAttribute("data-no-i18n-title") && translatedTitle && translatedTitle !== title) current.setAttribute("title", translatedTitle);
          if (translatedPlaceholder && translatedPlaceholder !== placeholder) current.setAttribute("placeholder", translatedPlaceholder);
          if (current.shadowRoot) visit(current.shadowRoot);
        }
      }
    };

    visit(root);
  }

  function apply() {
    document.documentElement.lang = locale;
    document.title = t("app.title");
    const baseUrl = new URL(location.pathname, location.origin).href;
    const setMeta = (selector, key, attributes = ["content"]) => {
      document.querySelectorAll(selector).forEach((element) => {
        attributes.forEach((attribute) => element.setAttribute(attribute, t(key)));
      });
    };
    setMeta('meta[name="description"]', "meta.description");
    setMeta('meta[name="apple-mobile-web-app-title"]', "app.title");
    setMeta('meta[property="og:title"]', "app.title");
    setMeta('meta[property="og:description"]', "meta.description");
    setMeta('meta[property="og:site_name"]', "meta.site_name");
    setMeta('meta[property="og:locale"]', "meta.og_locale");
    setMeta('meta[name="twitter:title"]', "app.title");
    setMeta('meta[name="twitter:description"]', "meta.description");
    document.querySelectorAll('meta[property="og:url"]').forEach((element) => element.setAttribute("content", baseUrl));
    document.querySelectorAll('link[rel="canonical"]').forEach((element) => element.href = baseUrl);
    document.querySelectorAll("[data-i18n]").forEach((element) => {
      element.textContent = t(element.dataset.i18n);
    });
    document.querySelectorAll("[data-i18n-title]").forEach((element) => {
      element.title = t(element.dataset.i18nTitle);
    });
    document.querySelectorAll("[data-i18n-aria]").forEach((element) => {
      element.setAttribute("aria-label", t(element.dataset.i18nAria));
    });
    translateText(document);
  }

  function setLocale(nextLocale) {
    if (!supported.includes(nextLocale) || !locales[nextLocale]) return;
    locale = nextLocale;
    storage.set(locale);
    try {
      const url = new URL(location.href);
      url.searchParams.set("lang", locale);
      history.replaceState(null, "", url);
    } catch (_) { /* file:// などで履歴を書き換えられなくても、言語の切り替え自体は続ける */ }
    apply();
    window.dispatchEvent(new CustomEvent("i18n:changed", { detail: { locale } }));
  }

  window.I18N = { supported, locale: () => locale, t, setLocale, apply, translateText };
  window.addEventListener("DOMContentLoaded", apply);
})();
