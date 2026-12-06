/* =========================================================
   Volleyball Yathu — Live Streaming (PeerJS)
   Robust P2P: host calls viewers, viewers answer.
   Includes TURN for Malawi mobile NATs + auto-reconnect.
   ========================================================= */

const LIVE = {
  state: 'idle', // idle | broadcasting | viewing
  localStream: null,
  currentRoom: null,
  hostPeer: null,
  viewerPeer: null,
  peers: new Map(), // peerId -> MediaConnection
  rooms: [],
  syncInterval: null,
  _viewerStreamTimer: null,

  init() {
    this.loadRooms();
    this.renderBroadcastButton();
    this.startRoomSync();
    // cleanup on unload
    window.addEventListener('beforeunload', () => {
      // keep room alive for 5 min in case of refresh; do not auto-end
    });
  },

  // ---------- ROOM SYNC ----------
  startRoomSync() {
    // poll every 2s + listen to Supabase realtime
    this.syncInterval = setInterval(() => {
      const before = JSON.stringify(this.rooms);
      this.loadRooms();
      this.checkForExpiredRooms();
      if (JSON.stringify(this.rooms) !== before) {
        window.dispatchEvent(new CustomEvent('gzvm:liveRoomsUpdated'));
      }
    }, 2000);

    window.addEventListener('gzvm:refresh', () => this.loadRooms());
    window.addEventListener('gzvm:sync', (e) => {
      if (!e.detail || e.detail.type === 'liveRooms' || !e.detail.type) this.loadRooms();
    });
    window.addEventListener('gzvm:liveRoomsUpdated', () => {});
  },

  checkForExpiredRooms() {
    const now = Date.now();
    const maxAge = 24 * 60 * 60 * 1000;
    let changed = false;
    this.rooms.forEach(r => {
      if (r.active && now - new Date(r.startedAt).getTime() > maxAge) {
        r.active = false;
        r.endedAt = new Date().toISOString();
        changed = true;
      }
    });
    if (changed) this.saveRooms();
  },

  // ---------- PEER / ICE ----------
  async ensurePeer() {
    if (window.Peer) return;
    await new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js';
      s.onload = resolve;
      s.onerror = () => reject(new Error('Could not load live-video library. Check your connection.'));
      document.head.appendChild(s);
    });
  },

  iceConfig() {
    return {
      // Use PeerJS cloud (0.peerjs.com) by default; only override ICE
      config: {
        iceServers: [
          { urls: 'stun:stun.l.google.com:19302' },
          { urls: 'stun:stun1.l.google.com:19302' },
          { urls: 'stun:stun2.l.google.com:19302' },
          { urls: 'stun:stun.relay.metered.ca:80' },
          // Free TURN — openrelay (works for most NATs in Malawi/Africa)
          { urls: 'turn:openrelay.metered.ca:80', username: 'openrelayproject', credential: 'openrelayproject' },
          { urls: 'turn:openrelay.metered.ca:443', username: 'openrelayproject', credential: 'openrelayproject' },
          { urls: 'turn:openrelay.metered.ca:443?transport=tcp', username: 'openrelayproject', credential: 'openrelayproject' }
        ],
        sdpSemantics: 'unified-plan'
      }
    };
  },

  // ---------- ROOMS STORAGE ----------
  loadRooms() {
    let local = [];
    try { local = JSON.parse(localStorage.getItem('gzvm_rooms') || '[]'); } catch { local = []; }
    const synced = (window.APP && Array.isArray(APP.data.liveRooms)) ? APP.data.liveRooms : [];
    const byId = new Map();
    [...local, ...synced].forEach(r => {
      if (!r || !r.id) return;
      const ex = byId.get(r.id);
      if (!ex) byId.set(r.id, r);
      else {
        // keep newer active state / peerId
        const exTime = new Date(ex.startedAt).getTime();
        const rTime = new Date(r.startedAt).getTime();
        if (rTime > exTime || (r.active && !ex.active) || (r.peerId && !ex.peerId)) byId.set(r.id, r);
      }
    });
    this.rooms = [...byId.values()].sort((a,b)=> new Date(b.startedAt)-new Date(a.startedAt));
  },

  saveRooms() {
    try { localStorage.setItem('gzvm_rooms', JSON.stringify(this.rooms)); } catch {}
    if (window.APP) {
      APP.data.liveRooms = this.rooms;
      APP.save();
      // immediate push if SYNC ready (don't wait for debounce)
      if (window.SYNC && SYNC.ready && SYNC.client) {
        // push each room individually for faster sync
        this.rooms.forEach(r => {
          if (r.active) SYNC.push('liveRooms', r);
        });
      }
    }
  },

  createRoom(hostName, title, description, type = 'p2p') {
    const room = {
      id: 'room_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      host: hostName || 'Broadcaster',
      title: title || 'Live stream',
      description: description || '',
      type,
      peerId: null,
      externalUrl: null,
      service: null,
      startedAt: new Date().toISOString(),
      viewers: 0,
      active: true
    };
    this.rooms.push(room);
    this.saveRooms();
    return room;
  },

  endRoom(roomId) {
    const r = this.rooms.find(x => x.id === roomId);
    if (r) { r.active = false; r.endedAt = new Date().toISOString(); }
    this.saveRooms();
  },

  getActiveRooms() {
    this.loadRooms();
    return this.rooms.filter(r => r.active);
  },

  listenToRooms(callback) {
    window.addEventListener('storage', e => {
      if (e.key === 'gzvm_rooms') { this.loadRooms(); callback(); }
    });
    window.addEventListener('gzvm:refresh', () => { this.loadRooms(); callback(); });
    window.addEventListener('gzvm:sync', () => { this.loadRooms(); callback(); });
    window.addEventListener('gzvm:liveRoomsUpdated', () => { callback(); });
    // poll fallback
    setInterval(() => {
      const before = JSON.stringify(this.rooms);
      this.loadRooms();
      if (JSON.stringify(this.rooms) !== before) callback();
    }, 2000);
  },

  watchUrl(room) {
    const u = new URL('live.html', location.href);
    if (room.peerId) u.searchParams.set('peer', room.peerId);
    u.searchParams.set('room', room.id);
    return u.href;
  },

  // ---------- CAMERA ----------
  async getCamera(optional = false) {
    if (this.localStream) return this.localStream;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      if (optional) return null;
      throw new Error('Camera needs HTTPS. Please open the site with https://');
    }
    try {
      this.localStream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
      });
      return this.localStream;
    } catch (err) {
      if (optional) return null;
      let msg = err.message || 'Camera denied';
      if (err.name === 'NotAllowedError') msg = 'Camera/mic permission denied. Please allow in browser settings and try again.';
      if (err.name === 'NotFoundError') msg = 'No camera found on this device.';
      throw new Error(msg);
    }
  },

  stopCamera() {
    if (this.localStream) {
      try { this.localStream.getTracks().forEach(t => t.stop()); } catch {}
      this.localStream = null;
    }
    if (this.hostPeer) { try { this.hostPeer.destroy(); } catch {} this.hostPeer = null; }
    if (this.viewerPeer) { try { this.viewerPeer.destroy(); } catch {} this.viewerPeer = null; }
    this.peers.forEach(c => { try { c.close(); } catch {} });
    this.peers.clear();
    if (this._viewerStreamTimer) { clearTimeout(this._viewerStreamTimer); this._viewerStreamTimer = null; }
  },

  // ---------- HOST: BROADCAST ----------
  async startCameraBroadcast(title) {
    await this.ensurePeer();
    const stream = await this.getCamera();
    const broadcastId = 'gzvb_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);

    this.hostPeer = new window.Peer(broadcastId, this.iceConfig());

    const peerId = await new Promise((resolve, reject) => {
      let done = false;
      const to = setTimeout(() => { if (!done) reject(new Error('Live server took too long. Check your internet and try again.')); }, 20000);
      this.hostPeer.on('open', id => {
        if (done) return; done = true; clearTimeout(to); resolve(id);
      });
      this.hostPeer.on('error', err => {
        const t = err && err.type;
        if (t === 'peer-unavailable') return; // not relevant for host
        if (!done) { done = true; clearTimeout(to); reject(new Error(err.message || 'Live connection failed')); }
      });
    });

    // incoming DATA connection: viewer signalling they want stream -> call them
    this.hostPeer.on('connection', conn => {
      // wait for open then call
      conn.on('open', () => {
        try {
          const call = this.hostPeer.call(conn.peer, stream);
          if (!call) return;
          this.peers.set(conn.peer, call);
          this._updateViewerCount();
          call.on('close', () => { this.peers.delete(conn.peer); this._updateViewerCount(); });
          call.on('error', () => { this.peers.delete(conn.peer); this._updateViewerCount(); });
        } catch (e) { console.warn('[LIVE] call failed', e); }
      });
      // also handle data messages if viewer sends anything
      conn.on('data', () => {});
      conn.on('close', () => {});
      conn.on('error', () => {});
    });

    // If viewer calls us directly (alternative path), answer with stream
    this.hostPeer.on('call', call => {
      try {
        call.answer(stream);
        this.peers.set(call.peer, call);
        this._updateViewerCount();
        call.on('stream', () => {}); // viewer stream (usually none)
        call.on('close', () => { this.peers.delete(call.peer); this._updateViewerCount(); });
        call.on('error', () => { this.peers.delete(call.peer); this._updateViewerCount(); });
      } catch (e) { console.warn('[LIVE] answer failed', e); }
    });

    this.hostPeer.on('disconnected', () => {
      try { this.hostPeer.reconnect(); } catch {}
    });
    this.hostPeer.on('close', () => {
      this.state = 'idle';
    });
    this.hostPeer.on('error', err => {
      console.warn('[LIVE] host error', err);
    });

    const me = window.APP && APP.currentUser();
    this.currentRoom = this.createRoom(me ? me.name : 'Broadcaster', title, '', 'p2p');
    this.currentRoom.peerId = peerId;
    this.saveRooms();
    this.state = 'broadcasting';
    const fab = document.getElementById('live-fab');
    if (fab) fab.classList.add('active');
    return this.currentRoom;
  },

  _updateViewerCount() {
    if (this.currentRoom) {
      this.currentRoom.viewers = this.peers.size;
      this.saveRooms();
    }
  },

  // ---------- VIEWER ----------
  async watchPeer(peerId, videoEl) {
    await this.ensurePeer();

    // cleanup previous viewer session
    if (this.viewerPeer) { try { this.viewerPeer.destroy(); } catch {} this.viewerPeer = null; }
    if (this._viewerStreamTimer) clearTimeout(this._viewerStreamTimer);

    const viewerId = 'gzvb_viewer_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
    this.viewerPeer = new window.Peer(viewerId, this.iceConfig());

    await new Promise((resolve, reject) => {
      let done = false;
      const to = setTimeout(() => { if (!done) reject(new Error('Could not reach the live server. Check your internet.')); }, 15000);
      this.viewerPeer.on('open', () => { if (!done) { done = true; clearTimeout(to); resolve(); } });
      this.viewerPeer.on('error', err => {
        if (!done && err && err.type !== 'peer-unavailable') { done = true; clearTimeout(to); reject(err); }
      });
    });

    // promise that resolves when we get remote stream
    const streamPromise = new Promise((resolve, reject) => {
      let gotStream = false;

      const onStream = (remoteStream) => {
        if (gotStream) return;
        gotStream = true;
        if (videoEl) {
          videoEl.srcObject = remoteStream;
          videoEl.muted = false;
          // try play; if blocked, mute and try again
          const tryPlay = () => videoEl.play().catch(() => {
            videoEl.muted = true;
            return videoEl.play().catch(()=>{});
          });
          tryPlay();
          // show unmute button if needed
          videoEl.addEventListener('volumechange', () => {}, { once: true });
        }
        resolve(remoteStream);
      };

      // Host will call us
      this.viewerPeer.on('call', call => {
        call.answer(); // one-way, no stream to send
        call.on('stream', onStream);
        call.on('close', () => {
          if (videoEl && !gotStream) {} // handled by timeout
        });
        call.on('error', (e) => { if (!gotStream) console.warn('[LIVE] call error', e); });
      });

      this.viewerPeer.on('error', err => {
        if (!gotStream && err && err.type === 'peer-unavailable') {
          reject(new Error('Stream offline — broadcaster ended or link expired. Ask for a new link.'));
        }
      });
      this.viewerPeer.on('disconnected', () => { try { this.viewerPeer.reconnect(); } catch {} });

      // Data connection to host — this triggers host to call us
      const conn = this.viewerPeer.connect(peerId, { reliable: true });
      let connOpened = false;
      const connTimeout = setTimeout(() => {
        if (!connOpened && !gotStream) {
          // still try alternative: directly call host with empty stream if possible
          // Some peer servers need this fallback
        }
      }, 4000);

      conn.on('open', () => {
        connOpened = true;
        clearTimeout(connTimeout);
        // keep alive ping
        try { conn.send({ t: 'hello', at: Date.now() }); } catch {}
      });
      conn.on('error', err => {
        clearTimeout(connTimeout);
        if (!gotStream) console.warn('[LIVE] data conn error', err);
      });
      conn.on('close', () => { clearTimeout(connTimeout); });

      // timeout if no stream arrives
      this._viewerStreamTimer = setTimeout(() => {
        if (!gotStream) reject(new Error('Still connecting… The broadcaster may have poor network or closed the tab. Try Refresh or ask for a new link.'));
      }, 18000);
    });

    // cleanup timer on success/fail
    try {
      const s = await streamPromise;
      if (this._viewerStreamTimer) { clearTimeout(this._viewerStreamTimer); this._viewerStreamTimer = null; }
      this.state = 'viewing';
      return s;
    } catch (e) {
      if (this._viewerStreamTimer) { clearTimeout(this._viewerStreamTimer); this._viewerStreamTimer = null; }
      throw e;
    }
  },

  autoJoinFromUrl() {
    // handled in live.html init; keep for backward compat
    const params = new URLSearchParams(location.search);
    const peer = params.get('peer');
    if (!peer || !location.pathname.endsWith('live.html')) return;
  },

  // ---------- UI: FAB ----------
  renderBroadcastButton() {
    if (document.getElementById('live-fab')) return;
    const fab = document.createElement('button');
    fab.id = 'live-fab';
    fab.className = 'live-fab';
    fab.innerHTML = '📡';
    fab.title = 'Go live';
    fab.setAttribute('aria-label', 'Go live');
    document.body.appendChild(fab);
    fab.addEventListener('click', () => this.openStreamModal());
    if (!document.getElementById('live-fab-styles')) {
      const style = document.createElement('style');
      style.id = 'live-fab-styles';
      style.textContent = `
        .live-fab {
          position: fixed; bottom: 24px; right: 100px;
          width: 60px; height: 60px; border-radius: 50%;
          background: linear-gradient(135deg, #ff3b6b 0%, #ffd400 100%);
          color: #0b1426; border: none; font-size: 1.6rem; cursor: pointer;
          box-shadow: 0 12px 0 0 rgba(0,0,0,0.35), 0 0 30px rgba(255,59,107,0.6);
          z-index: 90; transition: transform .15s;
        }
        .live-fab:hover { transform: translateY(-2px); }
        .live-fab.active { animation: livePulse 1.5s infinite; }
        @keyframes livePulse {
          0%,100% { box-shadow: 0 12px 0 0 rgba(0,0,0,0.35), 0 0 30px rgba(255,59,107,0.6); }
          50% { box-shadow: 0 12px 0 0 rgba(0,0,0,0.35), 0 0 50px rgba(255,59,107,1); }
        }
        .stream-modal-grid { display:grid; grid-template-columns:1fr 1fr; gap:1rem; margin-top:1rem; }
        @media (max-width:700px){ .stream-modal-grid{grid-template-columns:1fr} }
        .stream-choice { background:var(--c-deeper); border:2px solid rgba(255,255,255,0.1); border-radius:12px; padding:1.2rem; cursor:pointer; text-align:center; transition: border-color .2s, transform .15s; }
        .stream-choice:hover { border-color:var(--c-primary); transform: translateY(-2px); }
        .stream-choice .icon { font-size:2.5rem; }
        .video-preview { width:100%; background:#000; border-radius:12px; aspect-ratio:16/9; object-fit:cover; }
        .live-room-card { position:relative; background:var(--c-card); border:2px solid var(--c-danger); border-radius:12px; padding:1rem; margin-bottom:.8rem; }
        .live-room-card .live-pill { position:absolute; top:10px; right:10px; background:var(--c-danger); color:#fff; padding:.2rem .6rem; border-radius:99px; font-size:.7rem; font-weight:800; letter-spacing:.5px; }
        .share-link { width:100%; padding:.7rem; border-radius:10px; background:#000; color:#00ff88; border:1px solid rgba(255,255,255,.15); font-size:.82rem; font-family: ui-monospace, Menlo, monospace; }
      `;
      document.head.appendChild(style);
    }
  },

  // ---------- UI: MODAL ----------
  async openStreamModal(mode = null) {
    const existing = document.getElementById('stream-modal');
    if (existing) existing.remove();
    const modal = document.createElement('div');
    modal.id = 'stream-modal';
    modal.className = 'modal-backdrop open';
    modal.innerHTML = `
      <div class="modal" style="max-width:720px">
        <div class="modal-header"><h3>📡 Go Live</h3><button class="modal-close" data-close>✕</button></div>
        <p class="muted" style="font-size:.9rem">Start a camera stream — viewers just open your link. Or paste a YouTube / Twitch URL.</p>
        <div class="stream-modal-grid">
          <div class="stream-choice" id="choose-p2p"><div class="icon">🎥</div><h4>Camera stream</h4><p style="font-size:.85rem" class="muted">Anyone with the watch link can join. Works on phone & laptop.</p></div>
          <div class="stream-choice" id="choose-external"><div class="icon">📺</div><h4>YouTube / Twitch / Facebook</h4><p style="font-size:.85rem" class="muted">Paste a public watch URL.</p></div>
        </div>
        <div id="p2p-panel" style="display:none;margin-top:1.2rem">
          <div class="form-group"><label>Stream title</label><input id="p2p-title" class="form-control" placeholder="e.g. Lilongwe practice — U20"></div>
          <button class="btn btn-primary" id="start-camera-live">🎥 Go Live from camera</button>
          <video id="local-preview" class="video-preview" autoplay muted playsinline style="margin-top:.9rem;display:none"></video>
          <div id="share-wrap" style="display:none;margin-top:.9rem">
            <label class="muted" style="font-size:.75rem; letter-spacing:.5px; font-weight:800;">SHARE THIS WATCH LINK</label>
            <input id="share-link" class="share-link" readonly>
            <div style="display:flex; gap:.5rem; flex-wrap:wrap; margin-top:.6rem;">
              <button class="btn btn-accent btn-sm" id="copy-share">📋 Copy link</button>
              <button class="btn btn-ghost btn-sm" id="whatsapp-share">💬 WhatsApp</button>
              <button class="btn btn-ghost btn-sm" id="open-watch">▶ Open as viewer</button>
            </div>
            <p class="muted" style="font-size:.82rem;margin-top:.6rem">Keep this tab open while live. Viewers join instantly — no code to enter.</p>
            <div id="host-stats" class="muted" style="font-size:.85rem; margin-top:.5rem;"></div>
          </div>
          <button class="btn btn-ghost btn-sm" id="end-broadcast" style="margin-top:1rem;display:none">⏹ End Broadcast</button>
        </div>
        <div id="external-panel" style="display:none;margin-top:1.2rem">
          <div class="form-group"><label>Title</label><input id="ext-title" class="form-control" placeholder="e.g. Championship Final"></div>
          <div class="form-group"><label>Service</label>
            <select id="ext-service" class="form-control"><option>YouTube Live</option><option>Twitch</option><option>Facebook Live</option><option>Vimeo</option><option>Other</option></select>
          </div>
          <div class="form-group"><label>Watch URL</label><input id="ext-url" class="form-control" type="url" placeholder="https://www.youtube.com/watch?v=..."></div>
          <button class="btn btn-primary" id="start-external">🚀 Go Live</button>
        </div>
        <div style="margin-top:1.5rem;padding-top:1rem;border-top:1px solid rgba(255,255,255,.1)">
          <h4>📡 Currently Live</h4>
          <div id="active-rooms"></div>
          <p id="no-rooms" class="text-center muted" style="padding:1rem">No active streams right now.</p>
        </div>
      </div>`;
    document.body.appendChild(modal);
    const close = () => modal.remove();
    modal.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', close));
    modal.addEventListener('click', e => { if (e.target === modal) close(); });

    const showP2P = () => {
      document.getElementById('p2p-panel').style.display = 'block';
      document.getElementById('external-panel').style.display = 'none';
    };
    const showExt = () => {
      document.getElementById('p2p-panel').style.display = 'none';
      document.getElementById('external-panel').style.display = 'block';
    };
    document.getElementById('choose-p2p').onclick = showP2P;
    document.getElementById('choose-external').onclick = showExt;
    if (mode === 'p2p') showP2P();
    if (mode === 'external') showExt();

    // if already broadcasting, show share UI pre-filled
    if (this.state === 'broadcasting' && this.currentRoom) {
      showP2P();
      const preview = document.getElementById('local-preview');
      if (this.localStream) { preview.srcObject = this.localStream; preview.style.display = 'block'; }
      document.getElementById('share-wrap').style.display = 'block';
      document.getElementById('share-link').value = this.watchUrl(this.currentRoom);
      document.getElementById('end-broadcast').style.display = 'inline-flex';
      document.getElementById('start-camera-live').style.display = 'none';
      document.getElementById('host-stats').textContent = `Viewers: ${this.currentRoom.viewers || 0} • Live since ${new Date(this.currentRoom.startedAt).toLocaleTimeString()}`;
    }

    document.getElementById('start-camera-live').addEventListener('click', async () => {
      const btn = document.getElementById('start-camera-live');
      try {
        const title = document.getElementById('p2p-title').value.trim() || 'Live stream';
        btn.disabled = true;
        btn.textContent = 'Requesting camera…';
        const room = await this.startCameraBroadcast(title);
        const preview = document.getElementById('local-preview');
        preview.srcObject = this.localStream;
        preview.style.display = 'block';
        const link = this.watchUrl(room);
        document.getElementById('share-link').value = link;
        document.getElementById('share-wrap').style.display = 'block';
        document.getElementById('end-broadcast').style.display = 'inline-flex';
        btn.textContent = '● LIVE';
        btn.style.background = 'var(--c-success)';
        document.getElementById('host-stats').textContent = 'Waiting for viewers… Share the link!';
        APP.toast('You are live — copy the watch link', 'success');
        this.renderActiveRooms();
        // live viewer counter ticker
        const int = setInterval(() => {
          const el = document.getElementById('host-stats');
          if (!el || !this.currentRoom || this.state !== 'broadcasting') { clearInterval(int); return; }
          el.textContent = `Viewers: ${this.currentRoom.viewers || 0} • Tap Copy to share again`;
        }, 2000);
      } catch (e) {
        btn.disabled = false;
        btn.textContent = '🎥 Go Live from camera';
        APP.toast(e.message || 'Could not go live', 'error');
      }
    });

    document.getElementById('copy-share').addEventListener('click', () => {
      const v = document.getElementById('share-link').value;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(v).then(() => APP.toast('Watch link copied', 'success')).catch(()=> fallbackCopy(v));
      } else fallbackCopy(v);
      function fallbackCopy(text){
        const ta = document.getElementById('share-link'); ta.select(); document.execCommand('copy');
        APP.toast('Copied', 'success');
      }
    });
    document.getElementById('whatsapp-share').addEventListener('click', () => {
      const v = document.getElementById('share-link').value;
      const t = encodeURIComponent('Watch my live volleyball stream: ' + v);
      window.open('https://wa.me/?text=' + t, '_blank');
    });
    document.getElementById('open-watch').addEventListener('click', () => {
      const v = document.getElementById('share-link').value;
      if (v) window.open(v, '_blank');
    });
    document.getElementById('end-broadcast').addEventListener('click', () => { this.endBroadcast(); modal.remove(); });
    document.getElementById('start-external').addEventListener('click', () => {
      const title = document.getElementById('ext-title').value.trim() || 'Live Stream';
      const url = document.getElementById('ext-url').value.trim();
      if (!url) return APP.toast('Paste your stream URL', 'error');
      const me = APP.currentUser();
      this.currentRoom = this.createRoom(me ? me.name : 'Broadcaster', title, url, 'external');
      this.currentRoom.externalUrl = url;
      this.currentRoom.service = document.getElementById('ext-service').value;
      this.saveRooms();
      this.state = 'broadcasting';
      document.getElementById('live-fab')?.classList.add('active');
      APP.toast('You are live', 'success');
      modal.remove();
      // if on live.html, play it
      if (location.pathname.endsWith('live.html')) {
        const embed = this.toEmbedUrl(url);
        if (embed) window.open(embed, '_blank');
      }
    });
    this.renderActiveRooms();
  },

  endBroadcast() {
    if (this.currentRoom) { this.endRoom(this.currentRoom.id); this.currentRoom = null; }
    this.stopCamera();
    this.state = 'idle';
    document.getElementById('live-fab')?.classList.remove('active');
    APP.toast('Stream ended', 'info');
    this.renderActiveRooms();
  },

  cleanup() {
    this.stopCamera();
    if (this.syncInterval) clearInterval(this.syncInterval);
  },

  renderActiveRooms() {
    const wrap = document.getElementById('active-rooms');
    const empty = document.getElementById('no-rooms');
    if (!wrap) return;
    const active = this.getActiveRooms();
    if (!active.length) { wrap.innerHTML = ''; if (empty) empty.style.display = 'block'; return; }
    if (empty) empty.style.display = 'none';
    wrap.innerHTML = active.map(r => {
      const href = r.peerId ? `live.html?peer=${encodeURIComponent(r.peerId)}&room=${r.id}` : `live.html?room=${r.id}`;
      const isMine = this.currentRoom && this.currentRoom.id === r.id;
      return `<div class="live-room-card">
        <div class="live-pill">● LIVE • ${r.viewers || 0} watching</div>
        <h4 style="padding-right:70px">${APP.escapeHtml(r.title)}</h4>
        <p class="muted" style="font-size:.85rem">🎤 ${APP.escapeHtml(r.host)} · ${APP.escapeHtml(r.type === 'external' ? (r.service || 'External') : 'Camera')} • ${APP.fmtTime(r.startedAt)}</p>
        <div style="display:flex;gap:.4rem;margin-top:.6rem;flex-wrap:wrap">
          <a class="btn btn-primary btn-sm" href="${href}">▶ Watch</a>
          <button class="btn btn-ghost btn-sm" data-copy-link="${href}">📋 Copy link</button>
          ${isMine ? `<button class="btn btn-ghost btn-sm" data-end-room="${r.id}">⏹ End</button>` : ''}
        </div>
      </div>`;
    }).join('');
    wrap.querySelectorAll('[data-copy-link]').forEach(b => {
      b.addEventListener('click', () => {
        const abs = new URL(b.getAttribute('data-copy-link'), location.href).href;
        if (navigator.clipboard) navigator.clipboard.writeText(abs).then(() => APP.toast('Copied', 'success'));
        else { prompt('Copy link:', abs); }
      });
    });
    wrap.querySelectorAll('[data-end-room]').forEach(b => {
      b.addEventListener('click', () => this.endBroadcast());
    });
  },

  toEmbedUrl(url) {
    if (!url) return null;
    try {
      const u = new URL(url);
      if (u.hostname.includes('youtube.com')) {
        const v = u.searchParams.get('v');
        if (v) return `https://www.youtube.com/embed/${v}?autoplay=1&rel=0`;
        if (u.pathname.startsWith('/live/')) return `https://www.youtube.com/embed${u.pathname}?autoplay=1`;
        if (u.pathname.startsWith('/embed/')) return url + (url.includes('?') ? '&' : '?') + 'autoplay=1';
      }
      if (u.hostname === 'youtu.be') return `https://www.youtube.com/embed/${u.pathname.slice(1)}?autoplay=1`;
      if (u.hostname.includes('twitch.tv')) {
        const path = u.pathname.replace(/^\//, '').split('/')[0];
        if (path) return `https://player.twitch.tv/?channel=${path}&parent=${location.hostname}&autoplay=true`;
      }
      if (u.hostname.includes('facebook.com') || u.hostname.includes('fb.watch')) {
        return `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(url)}&autoplay=true`;
      }
      if (u.hostname.includes('vimeo.com')) {
        const id = u.pathname.split('/').filter(Boolean).pop();
        return `https://player.vimeo.com/video/${id}?autoplay=1`;
      }
      return url;
    } catch { return url; }
  }
};

LIVE.loadRooms();
window.LIVE = LIVE;
