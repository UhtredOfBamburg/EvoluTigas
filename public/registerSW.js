if ('serviceWorker' in navigator) {
  var base = location.pathname.indexOf('/EvoluTigas/') === 0 ? '/EvoluTigas/' : '/';
  navigator.serviceWorker
    .register(base + 'sw.js', { scope: base, updateViaCache: 'none' })
    .then(function(reg) {
      return reg.update();
    })
    .catch(function() {});
}
