// Runs before first paint (classic script in <head>) so the right theme,
// language and text direction are in place before anything is drawn.
(function () {
  var root = document.documentElement;
  try {
    var theme = localStorage.getItem('benri:theme');
    if (theme === 'light' || theme === 'dark') root.dataset.theme = theme;
  } catch (e) {}
  try {
    var supported = ['en', 'ja', 'zh', 'es', 'fr', 'de', 'pt', 'ko', 'ar', 'hi'];
    var q = new URLSearchParams(location.search).get('lang');
    var saved = localStorage.getItem('benri:lang');
    var pick = null;
    if (q && supported.indexOf(q.toLowerCase()) !== -1) pick = q.toLowerCase();
    else if (saved && supported.indexOf(saved) !== -1) pick = saved;
    else {
      var prefs = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || ''];
      for (var i = 0; i < prefs.length && !pick; i++) {
        var base = String(prefs[i]).toLowerCase().split('-')[0];
        if (supported.indexOf(base) !== -1) pick = base;
      }
    }
    pick = pick || 'en';
    root.lang = pick === 'zh' ? 'zh-Hans' : pick;
    root.dir = pick === 'ar' ? 'rtl' : 'ltr';
  } catch (e) {}
})();
