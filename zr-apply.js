/* ZetuRoots "Apply as an artist": a signed-in fan sends an application, an admin approves it in Admin > Accounts.
   Shows the state of the person's own application. All rules are enforced by the database. */
(function () {
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const FIELD = 'w-full rounded-xl bg-white/70 border border-ink/10 px-3 py-1.5 text-xs text-ink';
  let Z, sb, box;

  async function paint() {
    const u = Z.user();
    if (!u) { box.innerHTML = ''; return; }
    const [{ data: prof }, { data: apps, error }] = await Promise.all([
      sb.from('profiles').select('role').eq('id', u.id).maybeSingle(),
      sb.from('artist_applications').select('status,note,stage_name,reviewed_at').eq('user_id', u.id).order('created_at', { ascending: false }).limit(1),
    ]);
    if (error || !prof) { box.innerHTML = ''; return; }          // feature not switched on yet, or no profile: show nothing
    if (prof.role === 'artist' || prof.role === 'admin') { box.innerHTML = ''; return; }
    const a = (apps || [])[0];
    if (a && a.status === 'pending') {
      box.innerHTML = `<div class="rounded-xl bg-ink/[0.04] p-3 mb-3 text-xs text-ink"><b>Artist application sent</b> as ${esc(a.stage_name)}. We will let you know once it is reviewed.</div>`; return;
    }
    const counties = typeof KENYA_COUNTIES !== 'undefined' ? KENYA_COUNTIES : [];
    const rejected = a && a.status === 'rejected' ? `<p class="mb-2 text-[11px] text-text-muted">Last application was not approved${a.note ? ': ' + esc(a.note) : ''}.</p>` : '';
    box.innerHTML = `<details class="rounded-xl bg-ink/[0.04] p-3 mb-3 text-xs text-ink"><summary class="cursor-pointer font-bold">Are you an artist? Apply to be approved</summary>
      <form id="zr-apply-form" class="mt-2 space-y-2" novalidate>${rejected}
        <input id="zra-name" maxlength="80" placeholder="Stage name" class="${FIELD}"/>
        <select id="zra-county" class="${FIELD}"><option value="">County (optional)</option>${counties.map((c) => `<option>${esc(c)}</option>`).join('')}</select>
        <textarea id="zra-links" rows="3" maxlength="1000" placeholder="Your official links (YouTube, Spotify, Audiomack, Instagram…), one per line" class="${FIELD}"></textarea>
        <textarea id="zra-msg" rows="2" maxlength="600" placeholder="Anything we should know (optional)" class="${FIELD}"></textarea>
        <div class="flex items-center gap-2"><button class="bg-primary-gold text-black font-bold rounded-full px-4 py-1.5 text-xs">Send application</button><span id="zra-msg-out" class="text-[11px] text-text-muted" role="status"></span></div></form></details>`;
    $('#zr-apply-form').onsubmit = async (e) => {
      e.preventDefault();
      const out = $('#zra-msg-out'), name = $('#zra-name').value.trim(), links = $('#zra-links').value.trim();
      if (name.length < 2) return (out.textContent = 'Enter your stage name.');
      if (links.length < 5) return (out.textContent = 'Add at least one official link so we can check it is you.');
      out.textContent = 'Sending…';
      const { error: err } = await sb.rpc('submit_artist_application', { p_stage_name: name, p_county: $('#zra-county').value || null, p_country: 'KE', p_links: links, p_message: $('#zra-msg').value.trim() || null });
      if (err) return (out.textContent = err.message);
      Z.toast('Application sent.'); paint();
    };
  }

  // The account card is built by zr-cloud.js after sign-in state is known (and again when Studio opens), so watch for it.
  function ensure() {
    const anchor = document.getElementById('zr-auth'); if (!anchor) return;
    if (box && box.isConnected && box.previousElementSibling === anchor) return;
    box = document.createElement('div'); box.id = 'zr-apply'; anchor.insertAdjacentElement('afterend', box); paint();
  }
  function start() {
    Z = window.ZR; sb = Z.sb();
    let t; new MutationObserver(() => { clearTimeout(t); t = setTimeout(ensure, 50); }).observe(document.body, { childList: true, subtree: true });
    document.addEventListener('zr:auth', () => { ensure(); if (box) paint(); }); ensure();
  }
  if (window.ZR) start(); else document.addEventListener('zr:ready', start);
})();
