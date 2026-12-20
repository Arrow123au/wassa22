// Runs before first paint (classic script in <head>) so the right theme,
// language and text direction are in place before anything is drawn.
// Written for any browser, however old: if the site cannot start in it, this
// says so in the visitor's language instead of leaving an empty page.
(function () {
  var root = document.documentElement;
  var SUPPORTED = ['en', 'ja', 'zh', 'es', 'fr', 'de', 'pt', 'ko', 'ar', 'hi'];

  function read(key) {
    // Reading storage throws when the browser blocks it (all cookies off).
    try {
      return window.localStorage.getItem(key);
    } catch (e) {
      return null;
    }
  }

  // The same rules as matchLanguage() and pickLanguage() in i18n.js.
  function match(tag) {
    var parts = String(tag || '').toLowerCase().replace(/_/g, '-').split('-');
    var code = parts[0];
    if (SUPPORTED.indexOf(code) === -1) return null;
    var weak =
      (code === 'zh' && parts.indexOf('hans') === -1 && (parts.indexOf('hant') !== -1 || /^(tw|hk|mo)$/.test(parts[1] || ''))) ||
      (code === 'hi' && parts.indexOf('latn') !== -1);
    return { code: code, weak: weak };
  }

  function fromList(tags) {
    var nearMiss = null;
    for (var i = 0; i < tags.length; i++) {
      var m = match(tags[i]);
      if (m && !m.weak) return m.code;
      if (m && !nearMiss) nearMiss = m.code;
    }
    return nearMiss;
  }

  var theme = read('benri:theme');
  if (theme === 'light' || theme === 'dark') root.setAttribute('data-theme', theme);

  // On the published site (<html data-routing="path">) the address names the
  // language, B/ja/timer/, and it wins over everything else. The same rule
  // as readAddress() in address.js; B, the site's folder, is where this
  // script is.
  function fromPath() {
    try {
      if (root.getAttribute('data-routing') !== 'path') return null;
      var src = document.currentScript && document.currentScript.src;
      var at = src ? src.search(/assets\/js\/boot\.js(?:[?#]|$)/) : -1;
      if (at < 0) return null;
      var folder = src.slice(0, at).replace(/^[a-z][a-z0-9+.\-]*:\/\/[^\/]*/i, '');
      var path = location.pathname;
      if (path.indexOf(folder) !== 0) return null;
      var first = decodeURIComponent(path.slice(folder.length).split('/')[0]);
      return SUPPORTED.indexOf(first) !== -1 ? first : null;
    } catch (e) {
      return null;
    }
  }

  var pick = fromPath();
  if (!pick) {
    try {
      var q = /[?&]lang=([^&#]*)/.exec(location.search);
      var fromQuery = q && match(decodeURIComponent(q[1].replace(/\+/g, ' ')).replace(/^\s+|\s+$/g, ''));
      if (fromQuery) pick = fromQuery.code;
    } catch (e) {}
  }
  if (!pick) {
    var saved = read('benri:lang');
    if (saved && SUPPORTED.indexOf(saved) !== -1) pick = saved;
  }
  if (!pick) {
    try {
      var nav = window.navigator;
      pick = fromList(nav.languages && nav.languages.length ? nav.languages : [nav.language || nav.userLanguage || '']);
    } catch (e) {}
  }
  pick = pick || 'en';
  root.lang = pick === 'zh' ? 'zh-Hans' : pick;
  root.dir = pick === 'ar' ? 'rtl' : 'ltr';

  // By the time the page has loaded, app.js has drawn the header — unless
  // the browser is too old for JavaScript modules, or a file did not arrive.
  var CANNOT_START = {
    en: 'Benri could not start. Reload the page; if that does not help, update your browser or try another one.',
    ja: 'Benri を起動できませんでした。ページを再読み込みしてください。それでも開かない場合は、ブラウザを更新するか、別のブラウザでお試しください。',
    zh: 'Benri 无法启动。请刷新页面；如果仍然不行，请更新浏览器或换用其他浏览器。',
    es: 'Benri no pudo iniciarse. Vuelve a cargar la página; si no funciona, actualiza tu navegador o prueba con otro.',
    fr: 'Benri n’a pas pu démarrer. Rechargez la page\u00a0; si cela ne suffit pas, mettez à jour votre navigateur ou essayez-en un autre.',
    de: 'Benri konnte nicht starten. Lade die Seite neu; wenn das nicht hilft, aktualisiere deinen Browser oder probiere einen anderen aus.',
    pt: 'Não foi possível iniciar o Benri. Recarregue a página; se não resolver, atualize seu navegador ou use outro.',
    ko: 'Benri를 시작하지 못했습니다. 페이지를 새로 고치세요. 그래도 안 되면 브라우저를 업데이트하거나 다른 브라우저를 사용해 보세요.',
    ar: 'تعذّر تشغيل Benri. أعد تحميل الصفحة، وإن لم ينجح ذلك فحدِّث متصفحك أو جرّب متصفحًا آخر.',
    hi: 'Benri शुरू नहीं हो सका। पेज को फिर से लोड करें; अगर इससे बात न बने, तो अपना ब्राउज़र अपडेट करें या कोई दूसरा ब्राउज़र आज़माएँ।',
  };
  if (!window.addEventListener) return;
  window.addEventListener('load', function () {
    var main = document.getElementById('app');
    if (!main || document.querySelector('.site-header')) return;
    var section = document.createElement('section');
    section.className = 'home-intro';
    section.setAttribute('role', 'alert');
    var title = document.createElement('h1');
    title.className = 'home-intro__title';
    title.appendChild(document.createTextNode('Benri'));
    var text = document.createElement('p');
    text.className = 'home-intro__text';
    text.appendChild(document.createTextNode(CANNOT_START[pick] || CANNOT_START.en));
    section.appendChild(title);
    section.appendChild(text);
    main.appendChild(section);
  });
})();
