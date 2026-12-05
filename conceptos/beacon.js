// Cloudflare Web Analytics (cookie-free page views), shared by index.html and daily.html.
// Paste the site token below (README "Analytics"). Empty = off. Never loads on localhost.
(function () {
  var CF_BEACON_TOKEN = '';
  if (!CF_BEACON_TOKEN || /^(localhost|127\.|\[::1\])/.test(location.hostname)) return;
  var s = document.createElement('script');
  s.defer = true;
  s.src = 'https://static.cloudflareinsights.com/beacon.min.js';
  s.setAttribute('data-cf-beacon', JSON.stringify({ token: CF_BEACON_TOKEN, spa: true }));
  document.head.append(s);
})();
