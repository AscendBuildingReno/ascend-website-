/* Ascend lead tools: WhatsApp/call/form lead tracking + lead source capture.
   To switch on Google Ads conversion tracking, fill in AW_ID and the three labels
   (Google Ads → Goals → Conversions → click the action → Tag setup → "Install the tag yourself"). */
(function () {
  var AW_ID = '';            // e.g. 'AW-123456789'
  var LABELS = {
    form: '',                // "Submit lead form" (ID 7912133886)
    whatsapp: '',            // "WhatsApp button click" (ID 7968335004)
    call: ''                 // "Website phone number click" (ID 7968424232)
  };

  window.dataLayer = window.dataLayer || [];
  function gtag() { window.dataLayer.push(arguments); }

  if (AW_ID) {
    var s = document.createElement('script');
    s.async = true;
    s.src = 'https://www.googletagmanager.com/gtag/js?id=' + AW_ID;
    document.head.appendChild(s);
    gtag('js', new Date());
    gtag('config', AW_ID);
  }

  window.ascendTrack = function (type) {
    window.dataLayer.push({ event: 'ascend_lead', lead_type: type, page: location.pathname });
    if (AW_ID && LABELS[type]) {
      gtag('event', 'conversion', { send_to: AW_ID + '/' + LABELS[type] });
    }
  };

  /* Where did this visitor come from? Kept for the visit so the form can say. */
  function detectSource() {
    var q = new URLSearchParams(location.search);
    if (q.get('gclid') || q.get('gbraid') || q.get('wbraid')) return 'Google Ads';
    if (q.get('utm_source')) return q.get('utm_source') + (q.get('utm_medium') ? ' / ' + q.get('utm_medium') : '');
    var r = document.referrer || '';
    if (!r || r.indexOf(location.hostname) !== -1) return '';
    if (/google\./.test(r)) return 'Google (organic or Maps)';
    if (/bing\./.test(r)) return 'Bing';
    if (/facebook\.|instagram\./.test(r)) return 'Facebook / Instagram';
    if (/nextdoor\./.test(r)) return 'Nextdoor';
    return r.split('/')[2] || 'Other website';
  }
  var source = '';
  try {
    source = sessionStorage.getItem('ascend_source') || '';
    if (!source) { source = detectSource() || 'Direct'; sessionStorage.setItem('ascend_source', source); }
  } catch (e) { source = detectSource() || 'Direct'; }

  document.addEventListener('DOMContentLoaded', function () {
    var f = document.querySelector('input[name="lead_source"]');
    if (f) f.value = source + ' | ' + location.pathname;
  });

  /* Count taps on WhatsApp and phone links */
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[href]');
    if (!a) return;
    var h = a.getAttribute('href');
    if (/^https:\/\/wa\.me\//.test(h)) window.ascendTrack('whatsapp');
    else if (/^tel:/.test(h)) window.ascendTrack('call');
  }, true);
})();
