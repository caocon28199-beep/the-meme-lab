(function () {
  const LS_KEY = 'thememelab_gh_cfg_v1';
  const J2ME_EXTS = ['.jar', '.jad'];
  const RETRO_EXTS = ['.nes', '.gb', '.gbc', '.sms', '.gg'];

  let state = {
    owner: '',
    repo: '',
    branch: 'main',
    token: '',
    games: [],
    retro: [],
    mp3s: [],
    bridgeUrl: '',
    busy: false,
  };

  const $ = (id) => document.getElementById(id);

  function fmtSize(bytes) {
    const b = Number(bytes) || 0;
    if (b >= 1048576) return (b / 1048576).toFixed(2) + ' MB';
    return Math.max(1, Math.round(b / 1024)) + ' KB';
  }

  function detectFromLocation() {
    const host = (window.location.hostname || '').toLowerCase();
    const parts = (window.location.pathname || '').split('/').filter(Boolean);
    let owner = '', repo = '', espAddr = 'thememelab.github.io';

    if (host.endsWith('.github.io')) {
      owner = host.replace(/\.github\.io$/i, '');
      if (parts.length > 0 && !parts[0].endsWith('.html')) {
        repo = parts[0];
        espAddr = host + '/' + repo;
      } else {
        repo = host;
        espAddr = host;
      }
    } else if (host && host !== 'localhost' && host !== '127.0.0.1') {
      espAddr = host + (parts.length && !parts[0].endsWith('.html') ? '/' + parts[0] : '');
    }
    $('espAddressText').textContent = espAddr;
    return { owner, repo };
  }

  function loadSavedConfig() {
    const det = detectFromLocation();
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        state.owner = parsed.owner || det.owner || '';
        state.repo = parsed.repo || det.repo || '';
        state.branch = parsed.branch || 'main';
        state.token = parsed.token || '';
      } else {
        state.owner = det.owner;
        state.repo = det.repo;
      }
    } catch (_) {
      state.owner = det.owner;
      state.repo = det.repo;
    }
    $('inpOwner').value = state.owner;
    $('inpRepo').value = state.repo;
    $('inpToken').value = state.token;
    updateEspAddrDisplay();
  }

  function updateEspAddrDisplay() {
    const host = (window.location.hostname || '').toLowerCase();
    if (host && host !== 'localhost' && host !== '127.0.0.1' && window.location.protocol !== 'file:') {
      return;
    }
    if (state.owner && state.repo) {
      const rootRepo = (state.owner + '.github.io').toLowerCase();
      if (state.repo.toLowerCase() === rootRepo) {
        $('espAddressText').textContent = rootRepo;
      } else {
        $('espAddressText').textContent = state.owner.toLowerCase() + '.github.io/' + state.repo;
      }
    }
  }

  function showToast(msg, ok) {
    const el = $('authToast');
    el.textContent = msg;
    el.className = 'toast ' + (ok ? 'ok' : 'err');
  }

  function setProgress(active, pct, msg) {
    $('progWrap').style.display = active ? 'block' : 'none';
    $('progFg').style.width = Math.max(0, Math.min(100, pct || 0)) + '%';
    $('progTxt').textContent = msg || '';
  }

  async function ghApi(path, opts = {}) {
    if (!state.owner || !state.repo || !state.token) {
      throw new Error('Vui lòng nhập Owner, Tên Repo và GitHub Token ở khung trên trước khi tải lên/xóa!');
    }
    const headers = Object.assign({
      'Accept': 'application/vnd.github+json',
      'Authorization': 'Bearer ' + state.token,
      'X-GitHub-Api-Version': '2022-11-28',
    }, opts.headers || {});
    if (opts.body && typeof opts.body !== 'string') {
      headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(opts.body);
    }
    const url = path.startsWith('https://')
      ? path
      : `https://api.github.com/repos/${encodeURIComponent(state.owner)}/${encodeURIComponent(state.repo)}${path}`;
    const res = await fetch(url, Object.assign({}, opts, { headers }));
    if (!res.ok) {
      let detail = res.status + ' ' + res.statusText;
      try {
        const j = await res.json();
        if (j && j.message) detail = j.message;
      } catch (_) {}
      throw new Error('GitHub API lỗi: ' + detail);
    }
    if (res.status === 204) return null;
    return res.json();
  }

  function arrayBufferToBase64(buffer) {
    const bytes = new Uint8Array(buffer);
    const chunk = 0x8000;
    const parts = [];
    for (let i = 0; i < bytes.length; i += chunk) {
      parts.push(String.fromCharCode.apply(null, bytes.subarray(i, i + chunk)));
    }
    return btoa(parts.join(''));
  }

  function utf8ToBase64(str) {
    const bytes = new TextEncoder().encode(str);
    return arrayBufferToBase64(bytes.buffer);
  }

  function sanitizeFileName(name) {
    return (name || '').replace(/[\\/:*?"<>|\t\r\n]/g, '_').trim();
  }

  function retroTagInfo(name) {
    const low = name.toLowerCase();
    if (low.endsWith('.nes')) return { tag: 'NES', cls: 'tag-nes' };
    if (low.endsWith('.gbc')) return { tag: 'GBC', cls: 'tag-gbc' };
    if (low.endsWith('.gb'))  return { tag: 'GB',  cls: 'tag-gb' };
    if (low.endsWith('.sms')) return { tag: 'SMS', cls: 'tag-sms' };
    if (low.endsWith('.gg'))  return { tag: 'GG',  cls: 'tag-gg' };
    return { tag: 'ROM', cls: 'tag-nes' };
  }

  function parseTsv2(txt) {
    const out = [];
    (txt || '').split(/\r?\n/).forEach((line) => {
      const t = line.indexOf('\t');
      if (t > 0) {
        out.push({ name: line.slice(0, t).trim(), size: parseInt(line.slice(t + 1), 10) || 0 });
      }
    });
    return out;
  }

  function parseTsv3(txt) {
    const out = [];
    (txt || '').split(/\r?\n/).forEach((line) => {
      const p1 = line.indexOf('\t');
      const p2 = p1 > 0 ? line.indexOf('\t', p1 + 1) : -1;
      if (p1 > 0 && p2 > p1) {
        out.push({
          id: line.slice(0, p1).trim(),
          duration: parseInt(line.slice(p1 + 1, p2), 10) || 0,
          title: line.slice(p2 + 1).trim(),
        });
      }
    });
    return out;
  }

  async function refreshFromStaticOrGit() {
    const ts = Date.now();
    // 1. Neu da co Token + Repo -> doc truc tiep tu Git Tree (cap nhat tuc thi 0 giay!)
    if (state.owner && state.repo && state.token) {
      try {
        const repoInfo = await ghApi('');
        state.branch = repoInfo.default_branch || 'main';
        const ref = await ghApi(`/git/ref/heads/${encodeURIComponent(state.branch)}`);
        const tree = await ghApi(`/git/trees/${ref.object.sha}?recursive=1`);
        const games = [], retro = [], mp3Map = [];
        for (const it of (tree.tree || [])) {
          if (it.type !== 'blob') continue;
          if (it.path.startsWith('games/') && !it.path.slice(6).includes('/')) {
            const nm = it.path.slice(6);
            if (J2ME_EXTS.some((e) => nm.toLowerCase().endsWith(e))) {
              games.push({ name: nm, size: it.size || 0 });
            }
          } else if (it.path.startsWith('retro/') && !it.path.slice(6).includes('/')) {
            const nm = it.path.slice(6);
            if (RETRO_EXTS.some((e) => nm.toLowerCase().endsWith(e))) {
              retro.push({ name: nm, size: it.size || 0 });
            }
          } else if (it.path.startsWith('stream/') && it.path.toLowerCase().endsWith('.mp3')) {
            const id = it.path.slice(7, -4);
            mp3Map.push({ id, duration: 0, title: id.replace(/_/g, ' '), size: it.size || 0 });
          }
        }
        games.sort((a, b) => a.name.localeCompare(b.name));
        retro.sort((a, b) => a.name.localeCompare(b.name));
        state.games = games;
        state.retro = retro;
        state.mp3s = mp3Map;

        // Doc bridge_url neu co
        try {
          const br = await ghApi(`/contents/api/bridge_url?ref=${encodeURIComponent(state.branch)}`);
          if (br && br.content) {
            state.bridgeUrl = atob(br.content.replace(/\s+/g, '')).trim();
            $('inpBridge').value = state.bridgeUrl;
          }
        } catch (_) {}

        $('ghStatusPill').className = 'pill ok';
        $('ghStatusPill').textContent = `✅ Đã kết nối GitHub: ${state.owner}/${state.repo} (${state.branch})`;
        renderAll();
        return;
      } catch (e) {
        $('ghStatusPill').className = 'pill warn';
        $('ghStatusPill').textContent = '⚠️ Token/Repo chưa khớp — đang đọc chế độ công khai';
      }
    }

    // 2. Che do xem cong khai tren GitHub Pages
    try {
      const [rG, rR, rM, rB] = await Promise.all([
        fetch(`./api/esp32_games?_=${ts}`),
        fetch(`./api/esp32_retro?_=${ts}`),
        fetch(`./api/esp32_list?_=${ts}`),
        fetch(`./api/bridge_url?_=${ts}`),
      ]);
      if (rG.ok) state.games = parseTsv2(await rG.text());
      if (rR.ok) state.retro = parseTsv2(await rR.text());
      if (rM.ok) state.mp3s  = parseTsv3(await rM.text());
      if (rB.ok) {
        state.bridgeUrl = (await rB.text()).trim();
        $('inpBridge').value = state.bridgeUrl;
      }
    } catch (_) {}
    renderAll();
  }

  function renderAll() {
    $('cntJ2me').textContent = `(${state.games.length})`;
    $('cntRetro').textContent = `(${state.retro.length})`;
    $('cntMp3').textContent = `(${state.mp3s.length})`;

    // J2ME
    const lj = $('listJ2me');
    lj.innerHTML = '';
    if (state.games.length === 0) {
      lj.innerHTML = '<div style="color:#94a3b8;font-size:0.88rem;padding:8px;">Chưa có tệp .jar nào. Hãy kéo thả tệp .jar vào khung phía trên!</div>';
    } else {
      state.games.forEach((g) => {
        const row = document.createElement('div');
        row.className = 'item';
        const dlHref = `./games/${encodeURIComponent(g.name)}`;
        row.innerHTML = `
          <div class="item-left">
            <span class="sys-tag tag-jar">JAR</span>
            <div style="min-width:0;">
              <div class="item-name"></div>
              <div class="item-meta">${fmtSize(g.size)} • Sẵn sàng tải về thẻ SD (/J2ME)</div>
            </div>
          </div>
          <div class="item-actions">
            <a class="btn-link btn-slate" style="padding:6px 11px;font-size:0.8rem;" href="${dlHref}" download>⬇️ Tải</a>
            <button class="btn-red" data-del-j2me="${encodeURIComponent(g.name)}">🗑️ Xóa</button>
          </div>`;
        row.querySelector('.item-name').textContent = g.name;
        row.querySelector('[data-del-j2me]').addEventListener('click', () => deleteRepoFile('games/' + g.name, g.name));
        lj.appendChild(row);
      });
    }

    // RETRO
    const lr = $('listRetro');
    lr.innerHTML = '';
    if (state.retro.length === 0) {
      lr.innerHTML = '<div style="color:#94a3b8;font-size:0.88rem;padding:8px;">Chưa có ROM Retro nào. Hãy kéo thả .nes / .gb / .gbc / .sms / .gg vào khung trên!</div>';
    } else {
      state.retro.forEach((g) => {
        const ti = retroTagInfo(g.name);
        const row = document.createElement('div');
        row.className = 'item';
        const dlHref = `./retro/${encodeURIComponent(g.name)}`;
        row.innerHTML = `
          <div class="item-left">
            <span class="sys-tag ${ti.cls}">${ti.tag}</span>
            <div style="min-width:0;">
              <div class="item-name"></div>
              <div class="item-meta">${fmtSize(g.size)} • Hệ máy ${ti.tag}</div>
            </div>
          </div>
          <div class="item-actions">
            <a class="btn-link btn-slate" style="padding:6px 11px;font-size:0.8rem;" href="${dlHref}" download>⬇️ Tải</a>
            <button class="btn-red" data-del-retro="${encodeURIComponent(g.name)}">🗑️ Xóa</button>
          </div>`;
        row.querySelector('.item-name').textContent = g.name;
        row.querySelector('[data-del-retro]').addEventListener('click', () => deleteRepoFile('retro/' + g.name, g.name));
        lr.appendChild(row);
      });
    }

    // MP3
    const lm = $('listMp3');
    lm.innerHTML = '';
    if (state.mp3s.length === 0) {
      lm.innerHTML = '<div style="color:#94a3b8;font-size:0.88rem;padding:8px;">Chưa có bài nhạc MP3 tĩnh nào trên GitHub Pages.</div>';
    } else {
      state.mp3s.forEach((m) => {
        const row = document.createElement('div');
        row.className = 'item';
        const dlHref = `./stream/${encodeURIComponent(m.id)}.mp3`;
        row.innerHTML = `
          <div class="item-left">
            <span class="sys-tag tag-mp3">MP3</span>
            <div style="min-width:0;">
              <div class="item-name"></div>
              <div class="item-meta">${m.size ? fmtSize(m.size) : 'Cloud MP3'}</div>
            </div>
          </div>
          <div class="item-actions">
            <a class="btn-link btn-slate" style="padding:6px 11px;font-size:0.8rem;" href="${dlHref}" target="_blank">▶️ Nghe</a>
            <button class="btn-red" data-del-mp3="${encodeURIComponent(m.id)}">🗑️ Xóa</button>
          </div>`;
        row.querySelector('.item-name').textContent = m.title || m.id;
        row.querySelector('[data-del-mp3]').addEventListener('click', () => deleteMp3Track(m.id));
        lm.appendChild(row);
      });
    }
  }

  async function commitTreeChanges(extraTreeEntries, sizeUpdates, deletedPaths, commitMsg) {
    // 1. Lay HEAD & full recursive tree hien tai de tinh lai manifest chinh xac 100%
    const ref = await ghApi(`/git/ref/heads/${encodeURIComponent(state.branch)}`);
    const headSha = ref.object.sha;
    const headCommit = await ghApi(`/git/commits/${headSha}`);
    const baseTreeSha = headCommit.tree.sha;
    const fullTree = await ghApi(`/git/trees/${baseTreeSha}?recursive=1`);

    const gameMap = new Map();
    const retroMap = new Map();
    const mp3List = [];

    for (const it of (fullTree.tree || [])) {
      if (it.type !== 'blob') continue;
      if (deletedPaths.has(it.path)) continue;
      if (it.path.startsWith('games/') && !it.path.slice(6).includes('/')) {
        const nm = it.path.slice(6);
        if (J2ME_EXTS.some((e) => nm.toLowerCase().endsWith(e))) gameMap.set(nm, it.size || 0);
      } else if (it.path.startsWith('retro/') && !it.path.slice(6).includes('/')) {
        const nm = it.path.slice(6);
        if (RETRO_EXTS.some((e) => nm.toLowerCase().endsWith(e))) retroMap.set(nm, it.size || 0);
      } else if (it.path.startsWith('stream/') && it.path.toLowerCase().endsWith('.mp3')) {
        const id = it.path.slice(7, -4);
        mp3List.push(id);
      }
    }

    for (const [p, sz] of sizeUpdates.entries()) {
      if (p.startsWith('games/')) gameMap.set(p.slice(6), sz);
      else if (p.startsWith('retro/')) retroMap.set(p.slice(6), sz);
      else if (p.startsWith('stream/') && p.toLowerCase().endsWith('.mp3')) {
        const id = p.slice(7, -4);
        if (!mp3List.includes(id)) mp3List.push(id);
      }
    }

    const sortedGames = Array.from(gameMap.entries()).sort((a, b) => a[0].localeCompare(b[0]));
    const sortedRetro = Array.from(retroMap.entries()).sort((a, b) => a[0].localeCompare(b[0]));
    mp3List.sort();

    const espGamesTxt = sortedGames.map(([n, s]) => `${n}\t${s}`).join('\n') + (sortedGames.length ? '\n' : '');
    const espRetroTxt = sortedRetro.map(([n, s]) => `${n}\t${s}`).join('\n') + (sortedRetro.length ? '\n' : '');
    const espMp3Txt   = mp3List.map((id) => `${id}\t0\t${id.replace(/_/g, ' ')}`).join('\n') + (mp3List.length ? '\n' : '');

    const treeItems = extraTreeEntries.slice();
    for (const dp of deletedPaths) {
      treeItems.push({ path: dp, mode: '100644', type: 'blob', sha: null });
    }
    treeItems.push(
      { path: 'api/esp32_games', mode: '100644', type: 'blob', content: espGamesTxt },
      { path: 'api/esp32_games.txt', mode: '100644', type: 'blob', content: espGamesTxt },
      { path: 'api/games.json', mode: '100644', type: 'blob', content: JSON.stringify(sortedGames.map(([name, size]) => ({ name, size })), null, 2) },
      { path: 'api/esp32_retro', mode: '100644', type: 'blob', content: espRetroTxt },
      { path: 'api/esp32_retro.txt', mode: '100644', type: 'blob', content: espRetroTxt },
      { path: 'api/retro.json', mode: '100644', type: 'blob', content: JSON.stringify(sortedRetro.map(([name, size]) => ({ name, size })), null, 2) },
      { path: 'api/esp32_list', mode: '100644', type: 'blob', content: espMp3Txt },
      { path: 'api/esp32_list.txt', mode: '100644', type: 'blob', content: espMp3Txt }
    );

    const newTree = await ghApi('/git/trees', {
      method: 'POST',
      body: { base_tree: baseTreeSha, tree: treeItems },
    });
    const newCommit = await ghApi('/git/commits', {
      method: 'POST',
      body: { message: commitMsg, tree: newTree.sha, parents: [headSha] },
    });
    await ghApi(`/git/refs/heads/${encodeURIComponent(state.branch)}`, {
      method: 'PATCH',
      body: { sha: newCommit.sha, force: false },
    });
  }

  async function uploadFiles(fileList, kind) {
    if (state.busy || !fileList || fileList.length === 0) return;
    const valid = [];
    for (const f of Array.from(fileList)) {
      const low = f.name.toLowerCase();
      if (kind === 'j2me' && !J2ME_EXTS.some((e) => low.endsWith(e))) continue;
      if (kind === 'retro' && !RETRO_EXTS.some((e) => low.endsWith(e))) continue;
      if (kind === 'mp3' && !low.endsWith('.mp3')) continue;
      if (f.size > 95 * 1024 * 1024) {
        showToast(`Tệp ${f.name} vượt quá giới hạn 95 MB của GitHub Pages!`, false);
        return;
      }
      valid.push(f);
    }
    if (valid.length === 0) {
      showToast('Không có tệp hợp lệ đúng định dạng để tải lên!', false);
      return;
    }

    state.busy = true;
    try {
      const entries = [];
      const sizeUpdates = new Map();
      for (let i = 0; i < valid.length; i++) {
        const f = valid[i];
        const clean = sanitizeFileName(f.name);
        setProgress(true, Math.round((i * 100) / valid.length), `Đang mã hóa & đẩy lên GitHub (${i + 1}/${valid.length}): ${clean} (${fmtSize(f.size)})...`);
        const buf = await f.arrayBuffer();
        const b64 = arrayBufferToBase64(buf);
        const blob = await ghApi('/git/blobs', {
          method: 'POST',
          body: { content: b64, encoding: 'base64' },
        });
        if (kind === 'j2me') {
          entries.push({ path: 'games/' + clean, mode: '100644', type: 'blob', sha: blob.sha });
          sizeUpdates.set('games/' + clean, f.size);
        } else if (kind === 'retro') {
          entries.push({ path: 'retro/' + clean, mode: '100644', type: 'blob', sha: blob.sha });
          sizeUpdates.set('retro/' + clean, f.size);
        } else if (kind === 'mp3') {
          const baseId = clean.replace(/\.mp3$/i, '').replace(/\s+/g, '_');
          entries.push({ path: `stream/${baseId}.mp3`, mode: '100644', type: 'blob', sha: blob.sha });
          entries.push({ path: `download/${baseId}.mp3`, mode: '100644', type: 'blob', sha: blob.sha });
          sizeUpdates.set(`stream/${baseId}.mp3`, f.size);
        }
      }
      setProgress(true, 92, 'Đang cập nhật chỉ mục ESP32 & xuất bản lên GitHub Pages...');
      await commitTreeChanges(entries, sizeUpdates, new Set(), `[The Meme Lab] Upload ${valid.length} ${kind} file(s)`);
      setProgress(true, 100, 'Hoàn tất!');
      showToast(`Đã tải lên thành công ${valid.length} tệp! Đồng hồ ESP32 có thể tải về sau ~20-30 giây đồng bộ CDN.`, true);
      await refreshFromStaticOrGit();
    } catch (e) {
      showToast(e.message || String(e), false);
    } finally {
      state.busy = false;
      setTimeout(() => setProgress(false, 0, ''), 1200);
    }
  }

  async function deleteRepoFile(repoPath, label) {
    if (state.busy) return;
    if (!confirm(`Xóa "${label}" khỏi máy chủ GitHub Pages?`)) return;
    state.busy = true;
    try {
      setProgress(true, 50, `Đang xóa ${label}...`);
      await commitTreeChanges([], new Map(), new Set([repoPath]), `[The Meme Lab] Delete ${label}`);
      showToast(`Đã xóa "${label}" khỏi kho Cloud!`, true);
      await refreshFromStaticOrGit();
    } catch (e) {
      showToast(e.message || String(e), false);
    } finally {
      state.busy = false;
      setProgress(false, 0, '');
    }
  }

  async function deleteMp3Track(id) {
    if (state.busy) return;
    if (!confirm(`Xóa bài nhạc "${id}" khỏi GitHub Pages?`)) return;
    state.busy = true;
    try {
      setProgress(true, 50, `Đang xóa ${id}.mp3...`);
      await commitTreeChanges([], new Map(), new Set([`stream/${id}.mp3`, `download/${id}.mp3`]), `[The Meme Lab] Delete MP3 ${id}`);
      showToast(`Đã xóa bài nhạc "${id}"!`, true);
      await refreshFromStaticOrGit();
    } catch (e) {
      showToast(e.message || String(e), false);
    } finally {
      state.busy = false;
      setProgress(false, 0, '');
    }
  }

  function wireDropzone(dropId, inputId, kind) {
    const dz = $(dropId), inp = $(inputId);
    dz.addEventListener('click', () => inp.click());
    inp.addEventListener('change', () => {
      if (inp.files && inp.files.length) uploadFiles(inp.files, kind);
      inp.value = '';
    });
    ['dragenter', 'dragover'].forEach((ev) => dz.addEventListener(ev, (e) => {
      e.preventDefault(); e.stopPropagation(); dz.classList.add('drag');
    }));
    ['dragleave', 'drop'].forEach((ev) => dz.addEventListener(ev, (e) => {
      e.preventDefault(); e.stopPropagation(); dz.classList.remove('drag');
    }));
    dz.addEventListener('drop', (e) => {
      if (e.dataTransfer && e.dataTransfer.files) uploadFiles(e.dataTransfer.files, kind);
    });
  }

  // Wire UI events
  document.querySelectorAll('.tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      const target = btn.getAttribute('data-tab');
      ['j2me', 'retro', 'cloud'].forEach((k) => {
        $('tab-' + k).classList.toggle('hidden', k !== target);
      });
    });
  });

  $('btnCopyEsp').addEventListener('click', async () => {
    const txt = $('espAddressText').textContent.trim();
    try {
      await navigator.clipboard.writeText(txt);
      $('btnCopyEsp').textContent = '✅ Đã sao chép!';
      setTimeout(() => { $('btnCopyEsp').textContent = '📋 Sao chép địa chỉ ESP32'; }, 1800);
    } catch (_) {}
  });

  $('btnSaveAuth').addEventListener('click', async () => {
    state.owner = $('inpOwner').value.trim();
    state.repo = $('inpRepo').value.trim();
    state.token = $('inpToken').value.trim();
    localStorage.setItem(LS_KEY, JSON.stringify({
      owner: state.owner, repo: state.repo, branch: state.branch, token: state.token,
    }));
    updateEspAddrDisplay();
    try {
      const info = await ghApi('');
      state.branch = info.default_branch || 'main';
      showToast(`Kết nối thành công tới repo "${info.full_name}" (nhánh ${state.branch})! Giờ bạn có thể tải lên Game J2ME & Retro.`, true);
      await refreshFromStaticOrGit();
    } catch (e) {
      showToast(e.message || String(e), false);
    }
  });

  $('btnRefreshAll').addEventListener('click', () => refreshFromStaticOrGit());

  $('btnSaveBridge').addEventListener('click', async () => {
    if (state.busy) return;
    const val = $('inpBridge').value.trim().replace(/\/+$/, '');
    state.busy = true;
    try {
      setProgress(true, 60, 'Đang lưu cầu nối PC 24/7 lên GitHub Pages...');
      let sha = undefined;
      try {
        const cur = await ghApi(`/contents/api/bridge_url?ref=${encodeURIComponent(state.branch)}`);
        if (cur && cur.sha) sha = cur.sha;
      } catch (_) {}
      await ghApi('/contents/api/bridge_url', {
        method: 'PUT',
        body: Object.assign({
          message: '[The Meme Lab] Update PC 24/7 bridge URL',
          content: utf8ToBase64(val ? val + '\n' : ''),
          branch: state.branch,
        }, sha ? { sha } : {}),
      });
      state.bridgeUrl = val;
      showToast('Đã cập nhật link cầu nối Server PC 24/7 trên GitHub Pages!', true);
    } catch (e) {
      showToast(e.message || String(e), false);
    } finally {
      state.busy = false;
      setProgress(false, 0, '');
    }
  });

  wireDropzone('dropJ2me', 'fileJ2me', 'j2me');
  wireDropzone('dropRetro', 'fileRetro', 'retro');
  wireDropzone('dropMp3', 'fileMp3', 'mp3');

  loadSavedConfig();
  refreshFromStaticOrGit();
})();
