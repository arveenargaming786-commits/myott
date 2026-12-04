/* ScreenBox: कैटलॉग (Firestore) + एडमिन पैनल. एडमिन = ADMIN_EMAIL वाला Google खाता */
(function(){
  if(!cloud.ready) return;
  const ADMIN_EMAIL = 'arveenargaming786@gmail.com';
  const GRADS = ['linear-gradient(160deg,#0f4c5c,#e36414)','linear-gradient(160deg,#3a1c71,#d76d77)','linear-gradient(160deg,#134e5e,#71b280)','linear-gradient(160deg,#42275a,#734b6d)','linear-gradient(160deg,#7b1e3a,#f2a516)'];
  const BASE_DATA = DATA.slice(), BASE_MICRO = MICRO.slice();
  const col = () => cloud.db.collection('catalog');
  const SERVER = 'https://screenbox-server.onrender.com';
  let items = [];
  let uploading = false;

  const isAdmin = () => !!(user && user.email && String(user.email).toLowerCase() === ADMIN_EMAIL);
  const cleanUrl = u => /^https?:\/\//i.test(u || '') ? String(u).trim().replace(/['"()<>\s]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase()) : '';
  const errMsg = e => (e && e.code === 'permission-denied') ? 'अनुमति नहीं मिली: Firestore नियम अपडेट करें' : 'गड़बड़ी: ' + String((e && (e.code || e.message)) || '').slice(0, 50);

  /* Cloudinary पर अपलोड: पहले Render सर्वर से (सिर्फ़ एडमिन को) हस्ताक्षर, फिर फ़ाइल सीधे Cloudinary पर */
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const mb = n => (n / 1048576).toFixed(1);
  const mmss = sec => { sec = Math.max(0, Math.round(sec)); return Math.floor(sec / 60) + ' मिनट ' + (sec % 60) + ' सेकंड'; };
  const warmUp = () => { try{ fetch(SERVER + '/', {mode: 'no-cors'}).catch(() => {}); }catch(e){} };

  async function getSign(st){
    let lastErr;
    for(let i = 1; i <= 4; i++){
      try{
        const u = cloud.auth.currentUser;
        if(!u) throw new Error('पहले लॉगिन करें');
        const token = await u.getIdToken();
        const ac = new AbortController();
        const to = setTimeout(() => ac.abort(), 70000);
        let r;
        try{ r = await fetch(SERVER + '/sign', {method: 'POST', headers: {Authorization: 'Bearer ' + token}, signal: ac.signal}); }
        finally{ clearTimeout(to); }
        if(r.status === 403) throw Object.assign(new Error('यह खाता एडमिन नहीं है'), {fatal: true});
        if(!r.ok) throw new Error('सर्वर से अनुमति नहीं मिली');
        return await r.json();
      }catch(e){
        if(e.fatal || e.message === 'पहले लॉगिन करें') throw e;
        lastErr = e;
        st.textContent = 'नेटवर्क कमज़ोर है, दोबारा कोशिश (' + i + '/4)...';
        await wait(2500);
      }
    }
    throw new Error('इंटरनेट/सर्वर से जुड़ नहीं पाए। नेट देखकर दोबारा कोशिश करें।');
  }

  function sendOnce(file, s, st, tryNo){
    return new Promise((resolve, reject) => {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('api_key', s.api_key);
      fd.append('timestamp', s.timestamp);
      fd.append('signature', s.signature);
      fd.append('folder', s.folder);
      const x = new XMLHttpRequest();
      const t0 = Date.now();
      x.open('POST', 'https://api.cloudinary.com/v1_1/' + s.cloud_name + '/auto/upload');
      x.upload.onprogress = e => {
        if(!e.lengthComputable) return;
        const sec = (Date.now() - t0) / 1000, speed = e.loaded / Math.max(sec, 0.5);
        const left = (e.total - e.loaded) / Math.max(speed, 1);
        st.textContent = 'अपलोड हो रहा है: ' + Math.round(e.loaded / e.total * 100) + '% (' + mb(e.loaded) + ' / ' + mb(e.total) + ' MB) • '
          + (speed / 1024).toFixed(0) + ' KB/s • बचा: ' + mmss(left) + (tryNo > 1 ? ' • कोशिश ' + tryNo : '') + ' — स्क्रीन चालू रखें';
      };
      x.onload = () => {
        try{
          const j = JSON.parse(x.responseText);
          if(x.status >= 200 && x.status < 300 && j.secure_url) resolve(j.secure_url);
          else reject(Object.assign(new Error((j.error && j.error.message) || 'अपलोड नहीं हुआ'), {fatal: true}));
        }catch(e){ reject(new Error('अपलोड नहीं हुआ')); }
      };
      x.onerror = () => reject(new Error('नेटवर्क में गड़बड़ी'));
      x.ontimeout = () => reject(new Error('नेटवर्क में गड़बड़ी'));
      x.send(fd);
    });
  }

  async function uploadToCloud(file, st){
    if(!cloud.auth.currentUser) throw new Error('पहले लॉगिन करें');
    st.textContent = 'सर्वर से अनुमति ले रहे हैं... (सोया हो तो 1 मिनट तक लग सकता है)';
    warmUp();
    const s = await getSign(st);
    let lastErr;
    for(let n = 1; n <= 3; n++){
      try{ return await sendOnce(file, s, st, n); }
      catch(e){
        if(e.fatal) throw e;
        lastErr = e;
        st.textContent = 'नेट टूट गया, फिर से भेज रहे हैं (' + n + '/3)...';
        await wait(3000);
      }
    }
    throw new Error('अपलोड बीच में रुक गया। बेहतर नेट/Wi-Fi पर या छोटी फ़ाइल से दोबारा कोशिश करें।');
  }

  function toItem(it){
    const o = {
      id: Number(it.id), type: it.type || 'movie', title: esc(it.title || ''), access: it.access || 'free',
      price: Number(it.price) || 0, badge: esc(it.badge || 'नया'), meta: esc(it.meta || ''), age: esc(it.age || 'U/A 13+'),
      img: cleanUrl(it.img), video: cleanUrl(it.video), featured: !!it.featured,
      episodes: (Array.isArray(it.episodes) ? it.episodes : []).map(cleanUrl).filter(Boolean),
      g: GRADS[Math.abs(Number(it.id) || 0) % GRADS.length]
    };
    if(o.type === 'micro'){ o.eps = o.episodes.length || Number(it.eps) || 0; }
    return o;
  }

  function applyCatalog(){
    if(!items.length){
      DATA.splice(0, DATA.length, ...BASE_DATA);
      MICRO.splice(0, MICRO.length, ...BASE_MICRO);
    }else{
      const all = items.map(toItem);
      DATA.splice(0, DATA.length, ...all.filter(x => x.type !== 'micro').sort((a, b) => (b.featured - a.featured) || (a.id - b.id)));
      MICRO.splice(0, MICRO.length, ...all.filter(x => x.type === 'micro').sort((a, b) => a.id - b.id));
    }
    renderFeature(); render();
  }

  async function loadCatalog(){
    try{
      const s = await col().get();
      items = s.docs.map(d => Object.assign({docId: d.id}, d.data()));
      applyCatalog();
    }catch(e){ console.warn('कैटलॉग नहीं मिला', e); }
  }

  /* मुख्य पोस्टर: कंटेंट खाली हो तो छिपा दें */
  renderFeature = function(){
    const sec = document.querySelector('.feature'), c = DATA[0];
    if(!c){ sec.hidden = true; return; }
    sec.hidden = false;
    $('#fposter').style.background = bg(c);
    $('#fbadge').innerHTML = c.badge;
    $('#ftitle').innerHTML = c.title;
    $('#fmeta').innerHTML = c.meta + ' • ' + c.age;
  };
  $('#watchNow').onclick = () => { if(DATA[0]) open(DATA[0].id); };

  /* हर कंटेंट का अपना वीडियो लिंक */
  const _play = play;
  play = function(c, ep){
    if(!c.video) return _play(c, ep);
    openModal(`<h3>${c.title}</h3><p class="muted">${ep ? ('एपिसोड ' + ep + ' • ') : ''}अभी देखें</p>
      <video src="${c.video}" controls autoplay playsinline></video>`);
  };

  /* ---------- एडमिन पैनल ---------- */
  function bind(map){
    document.querySelectorAll('#modal [data-adm]').forEach(el => {
      el.onclick = () => { const f = map[el.dataset.adm]; if(f) f(el.dataset); };
    });
  }
  const typeName = {movie: 'फिल्म', series: 'सीरीज़', micro: 'माइक्रो-ड्रामा'};
  const accName = {free: 'मुफ़्त', ads: 'विज्ञापन', vip: 'VIP', ppv: 'PPV'};

  /* अपलोड की हुई फ़ाइलें वापस फ़ोन में सहेजना (बैकअप) */
  function downloadList(it){
    if(!it) return;
    const dlUrl = u => /\/upload\//.test(u) ? u.replace('/upload/', '/upload/fl_attachment/') : u;
    const list = [];
    if(it.img) list.push(['पोस्टर फ़ोटो', it.img]);
    if(it.video) list.push(['वीडियो', it.video]);
    (it.episodes || []).forEach((u, i) => { if(u) list.push(['एपिसोड ' + (i + 1), u]); });
    const rows = list.map(([lbl, u], i) => `
      <div class="plan" style="margin-top:10px;padding:14px">
        <b>${esc(lbl)}</b>
        <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap">
          <a class="btn light sm" style="max-width:none;text-decoration:none" href="${esc(dlUrl(u))}" target="_blank" rel="noopener">⬇ डाउनलोड</a>
          <button class="btn ghost sm" style="max-width:none" data-adm="cp" data-i="${i}">📋 लिंक कॉपी</button>
        </div>
      </div>`).join('');
    openModal(`<h3>${esc(it.title)}</h3>
      <p class="muted">डाउनलोड दबाने पर फ़ाइल फ़ोन के ब्राउज़र में खुलेगी और Downloads में सहेजी जाएगी। (हर डाउनलोड आपके Cloudinary के मुफ़्त डेटा से कटता है।)</p>
      ${rows || '<p class="muted" style="margin-top:12px">इस कंटेंट में अभी कोई फ़ाइल नहीं है।</p>'}
      <button class="btn ghost wide" style="margin-top:14px" data-adm="back">← वापस</button>`);
    bind({
      back: adminHome,
      cp: async d => {
        const u = list[Number(d.i)][1];
        try{ await navigator.clipboard.writeText(u); toast('लिंक कॉपी हो गया'); }
        catch(e){ window.prompt('इस लिंक को कॉपी करें', u); }
      }
    });
  }

  /* पूरे कंटेंट का बैकअप: सारी फ़ाइलें एक जगह */
  function backupAll(){
    const dlUrl = u => /\/upload\//.test(u) ? u.replace('/upload/', '/upload/fl_attachment/') : u;
    const files = [];
    items.slice().sort((a, b) => a.id - b.id).forEach(it => {
      if(it.img) files.push({t: it.title, l: 'पोस्टर', u: it.img});
      if(it.video) files.push({t: it.title, l: 'वीडियो', u: it.video});
      (it.episodes || []).forEach((u, i) => { if(u) files.push({t: it.title, l: 'एपिसोड ' + (i + 1), u}); });
    });
    const rows = files.map(f => `
      <div class="plan" style="margin-top:8px;padding:12px;display:flex;align-items:center;gap:10px;justify-content:space-between">
        <div style="min-width:0"><b style="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(f.t)}</b><span class="muted" style="font-size:14px">${esc(f.l)}</span></div>
        <a class="btn light sm" style="max-width:none;text-decoration:none;flex:none" href="${esc(dlUrl(f.u))}" target="_blank" rel="noopener">⬇</a>
      </div>`).join('');
    openModal(`<h3>💾 सबका बैकअप</h3>
      <p class="muted">कुल ${files.length} फ़ाइलें। हर ⬇ दबाने पर वह फ़ाइल ब्राउज़र में खुलकर Downloads में सहेजी जाएगी। (हर डाउनलोड आपके Cloudinary के मुफ़्त डेटा से कटता है।)</p>
      <button class="btn red wide" style="margin-top:12px" data-adm="cpall">📋 सारे लिंक कॉपी करें</button>
      <button class="btn ghost wide" style="margin-top:10px" data-adm="cpcat">🧾 कैटलॉग की जानकारी कॉपी करें</button>
      ${rows || '<p class="muted" style="margin-top:12px">अभी कोई फ़ाइल नहीं है।</p>'}
      <button class="btn ghost wide" style="margin-top:14px" data-adm="back">← वापस</button>`);
    const copy = async (text, ok) => {
      try{ await navigator.clipboard.writeText(text); toast(ok); }
      catch(e){ window.prompt('इसे कॉपी करें', text); }
    };
    bind({
      back: adminHome,
      cpall: () => copy(files.map(f => f.t + ' - ' + f.l + ': ' + f.u).join('\n'), 'सारे लिंक कॉपी हो गए'),
      cpcat: () => copy(JSON.stringify(items.map(it => ({
        id: it.id, type: it.type, title: it.title, access: it.access, price: it.price, badge: it.badge,
        meta: it.meta, age: it.age, img: it.img, video: it.video, episodes: it.episodes || [], featured: !!it.featured
      })), null, 2), 'कैटलॉग की जानकारी कॉपी हो गई')
    });
  }

  function adminHome(){
    const rows = items.slice().sort((a, b) => a.id - b.id).map(it => `
      <div class="plan" style="margin-top:10px;padding:14px">
        <b>${esc(it.title)}</b>
        <div class="muted" style="font-size:14px">${typeName[it.type] || ''} • ${accName[it.access] || ''}${it.featured ? ' • ★ मुख्य' : ''}</div>
        <div style="display:flex;gap:8px;margin-top:10px">
          <button class="btn ghost sm" data-adm="edit" data-id="${esc(it.docId)}">✏️ बदलें</button>
          <button class="btn ghost sm" data-adm="dl" data-id="${esc(it.docId)}">⬇ डाउनलोड</button>
          <button class="btn ghost sm" data-adm="del" data-id="${esc(it.docId)}">🗑 हटाएँ</button>
        </div>
      </div>`).join('');
    openModal(`<p class="eyebrow gold">ADMIN</p><h3>एडमिन पैनल</h3>
      <button class="btn red wide" style="margin-top:14px" data-adm="new">➕ नया कंटेंट जोड़ें</button>
      <button class="btn ghost wide" style="margin-top:10px" data-adm="members">👥 सदस्य</button>
      <button class="btn ghost wide" style="margin-top:10px" data-adm="backup">💾 सबका बैकअप</button>
      ${items.length ? '' : '<p class="muted" style="margin-top:14px">कैटलॉग खाली है, अभी डेमो कंटेंट दिख रहा है।</p><button class="btn light wide" style="margin-top:10px" data-adm="seed">डेमो कंटेंट कैटलॉग में डालें</button>'}
      ${rows}`);
    bind({
      new: () => adminForm(),
      members: members,
      backup: backupAll,
      seed: seed,
      edit: d => adminForm(items.find(x => x.docId === d.id)),
      dl: d => downloadList(items.find(x => x.docId === d.id)),
      del: async d => {
        if(!window.confirm('यह कंटेंट हटाएँ?')) return;
        try{ await col().doc(d.id).delete(); await loadCatalog(); toast('हट गया'); adminHome(); }
        catch(e){ toast(errMsg(e)); }
      }
    });
  }

  async function seed(){
    try{
      const b = cloud.db.batch();
      BASE_DATA.concat(BASE_MICRO).forEach(c => {
        b.set(col().doc(String(c.id)), {
          id: c.id, type: c.type, title: c.title, access: c.access || 'free', price: c.price || 0,
          badge: c.badge || '', meta: c.meta || '', age: c.age || '', img: '', video: '',
          eps: c.eps || 0, freeEps: c.freeEps || 0, featured: c.id === 1
        });
      });
      await b.commit(); await loadCatalog(); toast('डेमो कंटेंट जुड़ गया'); adminHome();
    }catch(e){ toast(errMsg(e)); }
  }

  function adminForm(it){
    it = it || {};
    const fld = (id, label, val, ph, type) => `<label class="muted" style="font-size:13px;display:block;margin-top:12px">${label}</label>
      <input class="input" style="margin-top:4px" id="${id}" type="${type || 'text'}" value="${esc(val == null ? '' : val)}" placeholder="${esc(ph || '')}">`;
    const upl = (id, label, val, ph, accept, btn) => fld(id, label, val, ph) +
      `<button class="btn ghost sm" style="margin-top:8px;max-width:none" data-adm="pick_${id}">${btn}</button><input type="file" id="file_${id}" accept="${accept}" hidden>`;
    const sel = (id, label, opts, cur) => `<label class="muted" style="font-size:13px;display:block;margin-top:12px">${label}</label>
      <select class="input" style="margin-top:4px" id="${id}">${opts.map(o => `<option value="${o[0]}" ${o[0] === cur ? 'selected' : ''}>${o[1]}</option>`).join('')}</select>`;
    openModal(`<h3>${it.docId ? 'बदलाव करें' : 'नया कंटेंट'}</h3>
      ${sel('f_type', 'किस तरह का', [['movie', 'फिल्म'], ['series', 'सीरीज़'], ['micro', 'माइक्रो-ड्रामा']], it.type || 'movie')}
      ${fld('f_title', 'नाम', it.title, 'कंटेंट का नाम')}
      ${sel('f_access', 'कौन देख सकता है', [['free', 'मुफ़्त'], ['ads', 'विज्ञापन समर्थित'], ['vip', 'VIP सब्सक्रिप्शन'], ['ppv', 'PPV (किराया)']], it.access || 'free')}
      ${fld('f_price', 'किराया ₹ (सिर्फ़ PPV के लिए)', it.price || '', '49', 'number')}
      ${fld('f_badge', 'बैज', it.badge, 'जैसे: नया, ट्रेंडिंग #1')}
      ${fld('f_meta', 'जानकारी', it.meta, 'जैसे: सीज़न 1 • 8 एपिसोड')}
      ${fld('f_age', 'उम्र', it.age, 'U/A 16+')}
      ${upl('f_img', 'पोस्टर फ़ोटो का लिंक', it.img, 'https://...', 'image/*', '📷 फ़ोटो अपलोड करें')}
      ${upl('f_video', 'वीडियो का सीधा लिंक (.mp4)', it.video, 'https://...', 'video/*', '🎬 वीडियो अपलोड करें')}
      <div class="muted" id="up_st" style="margin-top:10px;font-size:14px">फ़ोटो 10 MB और वीडियो 100 MB तक। वीडियो MP4 में रखें।</div>
      <label class="muted" style="font-size:13px;display:block;margin-top:16px">एपिसोड (सीरीज़ / माइक्रो-ड्रामा के लिए। फिल्म के लिए ऊपर वाला वीडियो काफ़ी है)</label>
      <div id="ep_box"></div>
      <button class="btn ghost sm" style="margin-top:10px;max-width:none" data-adm="addep">➕ एपिसोड जोड़ें</button>
      <label style="display:flex;gap:8px;align-items:center;margin-top:14px"><input type="checkbox" id="f_feat" ${it.featured ? 'checked' : ''}> मुख्य पोस्टर (सबसे ऊपर बड़ा)</label>
      <button class="btn red wide" data-adm="save">सेव करें</button>
      <button class="btn ghost wide" style="margin-top:10px" data-adm="back">रद्द</button>`);
    let eps = Array.isArray(it.episodes) ? it.episodes.slice() : [];
    const syncEps = () => document.querySelectorAll('#ep_box .ep_url').forEach((inp, i) => { eps[i] = inp.value.trim(); });
    function renderEps(){
      document.getElementById('ep_box').innerHTML = eps.map((u, i) => `
        <div class="plan" style="margin-top:10px;padding:12px">
          <b>एपिसोड ${i + 1}</b>
          <input class="input ep_url" style="margin-top:8px" value="${esc(u)}" placeholder="वीडियो का लिंक (https://...)">
          <div style="display:flex;gap:8px;margin-top:8px">
            <button class="btn ghost sm" style="max-width:none" data-epu="${i}">🎬 अपलोड</button>
            <button class="btn ghost sm" style="max-width:none" data-epd="${i}">✖ हटाएँ</button>
          </div>
          <input type="file" accept="video/*" id="epfile_${i}" hidden>
        </div>`).join('');
      document.querySelectorAll('#ep_box [data-epu]').forEach(b => { b.onclick = () => document.getElementById('epfile_' + b.dataset.epu).click(); });
      document.querySelectorAll('#ep_box [data-epd]').forEach(b => { b.onclick = () => { syncEps(); eps.splice(Number(b.dataset.epd), 1); renderEps(); }; });
      eps.forEach((_, i) => {
        document.getElementById('epfile_' + i).onchange = async ev => {
          const f = ev.target.files[0]; if(!f) return;
          const st = document.getElementById('up_st');
          if(f.size > 100 * 1024 * 1024){ st.textContent = '✖ फ़ाइल 100 MB से बड़ी है'; return; }
          uploading = true;
          try{
            const url = await uploadToCloud(f, st);
            document.querySelectorAll('#ep_box .ep_url')[i].value = url;
            st.textContent = '✔ एपिसोड ' + (i + 1) + ' अपलोड हो गया';
          }catch(e){ st.textContent = '✖ ' + e.message; }
          uploading = false;
        };
      });
    }
    renderEps();
    [['f_img', 10], ['f_video', 100]].forEach(([id, mb]) => {
      document.getElementById('file_' + id).onchange = async ev => {
        const f = ev.target.files[0]; if(!f) return;
        const st = document.getElementById('up_st');
        if(f.size > mb * 1024 * 1024){ st.textContent = '✖ फ़ाइल ' + mb + ' MB से बड़ी है'; return; }
        uploading = true;
        try{
          document.getElementById(id).value = await uploadToCloud(f, st);
          st.textContent = '✔ अपलोड हो गया';
        }catch(e){ st.textContent = '✖ ' + e.message; }
        uploading = false;
      };
    });
    bind({
      back: adminHome,
      pick_f_img: () => document.getElementById('file_f_img').click(),
      pick_f_video: () => document.getElementById('file_f_video').click(),
      addep: () => { syncEps(); eps.push(''); renderEps(); },
      save: async () => {
        if(uploading) return toast('अपलोड पूरा होने दें');
        syncEps();
        const episodes = eps.filter(Boolean);
        const v = id => document.getElementById(id).value.trim();
        const type = v('f_type'), title = v('f_title');
        if(!title) return toast('नाम लिखें');
        const id = it.docId ? Number(it.docId) : Date.now();
        try{
          await col().doc(String(id)).set({
            id, type, title, access: type === 'micro' ? 'free' : v('f_access'), price: Number(v('f_price')) || 0,
            badge: v('f_badge'), meta: v('f_meta'), age: v('f_age') || 'U/A 13+', img: v('f_img'), video: v('f_video'),
            episodes, eps: episodes.length,
            featured: document.getElementById('f_feat').checked
          });
          await loadCatalog(); toast('सेव हो गया'); adminHome();
        }catch(e){ toast(errMsg(e)); }
      }
    });
  }

  async function members(){
    openModal('<h3>सदस्य</h3><p class="muted">लोड हो रहा है...</p>');
    try{
      const s = await cloud.db.collection('users').get();
      const rows = s.docs.map(d => Object.assign({uid: d.id}, d.data())).map(r => `
        <div class="plan" style="margin-top:10px;padding:14px">
          <b>${esc(r.name || '')}</b>
          <div class="muted" style="font-size:14px;word-break:break-all">${esc(r.email || '')}</div>
          ${r.premium ? '<div class="gold" style="margin-top:6px">♛ प्रीमियम</div>'
            : `<button class="btn light sm" style="margin-top:10px" data-adm="grant" data-uid="${esc(r.uid)}">♛ प्रीमियम दें</button>`}
        </div>`).join('');
      openModal(`<h3>सदस्य (${s.size})</h3>${rows || '<p class="muted">अभी कोई सदस्य नहीं।</p>'}
        <button class="btn ghost wide" style="margin-top:14px" data-adm="back">← वापस</button>`);
      bind({
        back: adminHome,
        grant: async d => {
          try{ await cloud.db.collection('users').doc(d.uid).set({premium: true}, {merge: true}); toast('प्रीमियम दे दिया'); members(); }
          catch(e){ toast(errMsg(e)); }
        }
      });
    }catch(e){ closeModal(); toast(errMsg(e)); }
  }

  function mountAdminBtn(){
    let b = document.getElementById('adminBtn');
    if(isAdmin()){
      if(!b){
        b = document.createElement('button');
        b.id = 'adminBtn'; b.className = 'btn light sm'; b.textContent = '⚙ एडमिन';
        b.style.cssText = 'position:fixed;left:14px;bottom:18px;z-index:60;box-shadow:0 6px 24px rgba(0,0,0,.5)';
        b.onclick = adminHome;
        document.body.appendChild(b);
      }
    }else if(b){ b.remove(); }
  }

  cloud.auth.onAuthStateChanged(() => { mountAdminBtn(); setTimeout(mountAdminBtn, 600); });
  mountAdminBtn();
  loadCatalog();
})();
