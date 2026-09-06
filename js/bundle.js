/* =========================================================
   Volleyball Yathu — Supabase Sync
   Cross-device real-time sync — always on, no popups
   ========================================================= */

const SYNC = {
  client: null,
  ready: false,
  config: {
    url: 'https://pttzavzoarznsmskcnxc.supabase.co',
    anonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InB0dHphdnpvYXJ6bnNtc2tjbnhjIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODc2NTEzMTIsImV4cCI6MjEwMzIyNzMxMn0.A-xRb6dheszcrwIAsxZQqSBB1tNieL7knodQEzHMtV8',
  },

  isConfigured() {
    const key = this.config.anonKey || localStorage.getItem('vy_anon_key');
    return !!(this.config.url && key);
  },

  getKey() {
    return this.config.anonKey || localStorage.getItem('vy_anon_key');
  },

  async init() {
    if (this._inited) return;
    this._inited = true;
    
    if (!this.isConfigured()) {
      return;
    }
    
    try {
      if (!window.supabase) {
        await new Promise((resolve, reject) => {
          const s = document.createElement('script');
          s.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2';
          s.onload = resolve;
          s.onerror = reject;
          document.head.appendChild(s);
        });
      }
      
      this.client = window.supabase.createClient(this.config.url, this.getKey());
      this.ready = true;
      
      // Pull all existing data on startup
      await this.pullAll();
      
      // Subscribe to changes
      this.subscribeToChanges();
      
      // Hook APP.save() to auto-sync
      this.installSaveHook();
      
      // Refresh UI
      window.dispatchEvent(new CustomEvent('gzvm:refresh'));
      
      // Periodic sync every 30 seconds
      setInterval(() => {
        if (this.ready) this.pullAll();
      }, 30000);
      
    } catch (err) {
      // Silent fail - retry in 15 seconds
      setTimeout(() => {
        this._inited = false;
        this.init();
      }, 15000);
    }
  },

  subscribeToChanges() {
    if (!this.client) return;
    try {
      this.client
        .channel('vy-changes')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'gzvm_sync' },
          payload => this.handleChange(payload))
        .subscribe((status) => {
          if (status === 'CHANNEL_ERROR') {
            setTimeout(() => this.subscribeToChanges(), 5000);
          }
        });
    } catch (e) {
      // Silent fail
    }
  },

  async pullAll() {
    if (!this.ready || !this.client) return;
    try {
      const { data, error } = await this.client.from('gzvm_sync').select('*');
      if (error) throw error;
      if (!data || !data.length) return;

      let changed = false;
      data.forEach(row => {
        const type = row.entity_type;
        if (!APP.data[type]) return;
        if (Array.isArray(APP.data[type])) {
          const idx = APP.data[type].findIndex(x => x.id === row.entity_id);
          if (idx >= 0) {
            const existing = APP.data[type][idx];
            if (!existing.updated_at || new Date(row.updated_at) > new Date(existing.updated_at)) {
              APP.data[type][idx] = { ...row.data, updated_at: row.updated_at };
              changed = true;
            }
          } else {
            APP.data[type].push({ ...row.data, updated_at: row.updated_at });
            changed = true;
          }
        } else {
          APP.data[type] = row.data;
          changed = true;
        }
      });
      
      if (changed) {
        try { localStorage.setItem(APP.storageKey, JSON.stringify(APP.data)); } catch(e) {}
        window.dispatchEvent(new CustomEvent('gzvm:refresh'));
      }
    } catch (e) {
      // Silent fail
    }
  },

  async push(entityType, entity) {
    if (!this.ready || !this.client || !entity || !entity.id) return;
    try {
      await this.client.from('gzvm_sync').upsert({
        entity_type: entityType,
        entity_id: entity.id,
        data: { ...entity, updated_at: new Date().toISOString() },
        updated_at: new Date().toISOString()
      }, { onConflict: 'entity_type,entity_id' });
    } catch (e) {
      // Silent fail
    }
  },

  async pushAll(data) {
    if (!this.ready || !this.client) return;
    const rows = [];
    for (const [type, list] of Object.entries(data)) {
      if (!Array.isArray(list)) continue;
      list.forEach(entity => {
        if (entity && entity.id) {
          rows.push({
            entity_type: type,
            entity_id: entity.id,
            data: { ...entity, updated_at: new Date().toISOString() },
            updated_at: new Date().toISOString()
          });
        }
      });
    }
    if (!rows.length) return;
    try {
      for (let i = 0; i < rows.length; i += 100) {
        const batch = rows.slice(i, i + 100);
        const { error } = await this.client.from('gzvm_sync').upsert(batch, { onConflict: 'entity_type,entity_id' });
        if (error) throw error;
      }
    } catch (e) {
      // Silent fail
    }
  },

  async uploadFile(bucket, file, pathPrefix = '') {
    if (!this.ready || !this.client || !file) return null;
    try {
      const ext = file.name.split('.').pop();
      const path = `${pathPrefix}/${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`;
      const { error } = await this.client.storage.from(bucket).upload(path, file, { upsert: true });
      if (error) throw error;
      const { data: urlData } = this.client.storage.from(bucket).getPublicUrl(path);
      return urlData.publicUrl;
    } catch (e) {
      return null;
    }
  },

  handleChange(payload) {
    const { eventType, new: newRow, old: oldRow } = payload;
    const row = newRow || oldRow;
    if (!row) return;

    const { entity_type, entity_id, data } = row;
    if (!APP.data[entity_type]) return;

    const list = APP.data[entity_type];
    const idx = list.findIndex(x => x.id === entity_id);

    if (eventType === 'DELETE') {
      if (idx >= 0) list.splice(idx, 1);
    } else if (idx >= 0) {
      list[idx] = { ...list[idx], ...data };
    } else {
      list.push(data);
    }
    
    try { localStorage.setItem(APP.storageKey, JSON.stringify(APP.data)); } catch(e) {}
    window.dispatchEvent(new CustomEvent('gzvm:sync', { detail: { type: entity_type, eventType } }));
    window.dispatchEvent(new CustomEvent('gzvm:refresh'));
  },

  installSaveHook() {
    if (APP.__syncHooked) return;
    APP.__syncHooked = true;
    const originalSave = APP.save.bind(APP);
    APP.save = function () {
      originalSave();
      clearTimeout(APP.__syncTimer);
      APP.__syncTimer = setTimeout(() => {
        if (SYNC.ready) SYNC.pushAll(APP.data);
      }, 500);
    };
  }
};

window.SYNC = SYNC;
/* =========================================================
   Live streaming — PeerJS (watch via link) + YouTube/Twitch
   Viewers open a link. No offer/answer codes.
   ========================================================= */

const LIVE = {
  state: 'idle',
  localStream: null,
  currentRoom: null,
  hostPeer: null,
  viewerPeer: null,
  peers: new Map(),
  rooms: [],
  syncInterval: null,

  init() {
    this.loadRooms();
    this.renderBroadcastButton();
    this.autoJoinFromUrl();
    this.startRoomSync();
  },

  // Start continuous room sync
  startRoomSync() {
    // Sync rooms every 2 seconds
    this.syncInterval = setInterval(() => {
      this.loadRooms();
      this.checkForExpiredRooms();
    }, 2000);
    
    // Listen for sync events
    window.addEventListener('gzvm:refresh', () => {
      this.loadRooms();
    });
    
    window.addEventListener('gzvm:sync', (e) => {
      if (e.detail?.type === 'liveRooms') {
        this.loadRooms();
      }
    });
  },

  // Check for and remove expired rooms (older than 24 hours)
  checkForExpiredRooms() {
    const now = Date.now();
    const maxAge = 24 * 60 * 60 * 1000; // 24 hours
    let changed = false;
    
    this.rooms = this.rooms.filter(r => {
      const age = now - new Date(r.startedAt).getTime();
      if (age > maxAge && r.active) {
        r.active = false;
        r.endedAt = new Date().toISOString();
        changed = true;
      }
      return true;
    });
    
    if (changed) {
      this.saveRooms();
    }
  },

  async ensurePeer() {
    if (window.Peer) return;
    await new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js';
      s.onload = resolve;
      s.onerror = () => reject(new Error('Could not load the live-video library'));
      document.head.appendChild(s);
    });
  },

  iceConfig() {
    return {
      config: {
        iceServers: [
          { urls: 'stun:stun.l.google.com:19302' },
          { urls: 'stun:stun1.l.google.com:19302' },
          { urls: 'stun:stun2.l.google.com:19302' }
        ]
      }
    };
  },

  loadRooms() {
    let local = [];
    try { local = JSON.parse(localStorage.getItem('gzvm_rooms') || '[]'); } catch { local = []; }
    const synced = (window.APP && Array.isArray(APP.data.liveRooms)) ? APP.data.liveRooms : [];
    const byId = new Map();
    
    // Merge local and synced rooms, preferring newer data
    [...local, ...synced].forEach(r => {
      if (r && r.id) {
        const existing = byId.get(r.id);
        if (!existing || new Date(r.startedAt) > new Date(existing.startedAt)) {
          byId.set(r.id, r);
        }
      }
    });
    
    this.rooms = [...byId.values()];
  },

  saveRooms() {
    try { 
      localStorage.setItem('gzvm_rooms', JSON.stringify(this.rooms)); 
    } catch (e) {
      console.warn('[LIVE] Failed to save rooms to localStorage:', e);
    }
    
    if (window.APP) {
      APP.data.liveRooms = this.rooms;
      // Force save and sync
      APP.save();
    }
  },

  createRoom(hostName, title, description, type = 'p2p') {
    const room = {
      id: 'room_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      host: hostName,
      title: title || 'Live stream',
      description: description || '',
      type,
      peerId: null,
      externalUrl: null,
      startedAt: new Date().toISOString(),
      viewers: 0,
      active: true
    };
    this.rooms = this.rooms.filter(r => r.id !== room.id);
    this.rooms.push(room);
    this.saveRooms();
    return room;
  },

  endRoom(roomId) {
    const r = this.rooms.find(x => x.id === roomId);
    if (r) { 
      r.active = false; 
      r.endedAt = new Date().toISOString(); 
    }
    this.saveRooms();
  },

  getActiveRooms() {
    this.loadRooms();
    return this.rooms.filter(r => r.active);
  },

  listenToRooms(callback) {
    window.addEventListener('storage', e => {
      if (e.key === 'gzvm_rooms') { 
        this.loadRooms(); 
        callback(); 
      }
    });
    window.addEventListener('gzvm:refresh', () => { 
      this.loadRooms(); 
      callback(); 
    });
    setInterval(() => {
      const before = JSON.stringify(this.rooms);
      this.loadRooms();
      if (JSON.stringify(this.rooms) !== before) callback();
    }, 2000); // Check every 2 seconds
  },

  async getCamera(optional = false) {
    if (this.localStream) return this.localStream;
    if (!navigator.mediaDevices?.getUserMedia) {
      if (optional) return null;
      throw new Error('Camera needs HTTPS or localhost.');
    }
    try {
      this.localStream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
        audio: { echoCancellation: true, noiseSuppression: true }
      });
      return this.localStream;
    } catch (err) {
      if (optional) return null;
      throw new Error('Camera/mic access denied: ' + err.message);
    }
  },

  stopCamera() {
    if (this.localStream) {
      this.localStream.getTracks().forEach(t => t.stop());
      this.localStream = null;
    }
    if (this.hostPeer) { try { this.hostPeer.destroy(); } catch {} this.hostPeer = null; }
    if (this.viewerPeer) { try { this.viewerPeer.destroy(); } catch {} this.viewerPeer = null; }
    this.peers.forEach(c => { try { c.close(); } catch {} });
    this.peers.clear();
  },

  watchUrl(room) {
    const u = new URL('live.html', location.href);
    if (room.peerId) u.searchParams.set('peer', room.peerId);
    u.searchParams.set('room', room.id);
    return u.href;
  },

  async startCameraBroadcast(title) {
    await this.ensurePeer();
    const stream = await this.getCamera();
    
    // Create a unique peer ID for this broadcast
    const broadcastId = 'gzvb_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);
    
    this.hostPeer = new window.Peer(broadcastId, this.iceConfig());
    
    const peerId = await new Promise((resolve, reject) => {
      this.hostPeer.on('open', id => {
        console.log('[LIVE] Host peer opened with ID:', id);
        resolve(id);
      });
      this.hostPeer.on('error', err => {
        console.error('[LIVE] Host peer error:', err);
        reject(err);
      });
      setTimeout(() => reject(new Error('Live connection timed out')), 15000);
    });

    // When a viewer connects, call them with our stream
    this.hostPeer.on('connection', conn => {
      console.log('[LIVE] Viewer connected:', conn.peer);
      
      // Call the viewer with our video stream
      const call = this.hostPeer.call(conn.peer, stream);
      this.peers.set(conn.peer, call);
      
      call.on('stream', remoteStream => {
        console.log('[LIVE] Received stream back from viewer (expected for P2P)');
      });
      
      call.on('close', () => {
        console.log('[LIVE] Viewer call closed:', conn.peer);
        this.peers.delete(conn.peer);
        if (this.currentRoom) {
          this.currentRoom.viewers = this.peers.size;
          this.saveRooms();
        }
      });
      
      if (this.currentRoom) {
        this.currentRoom.viewers = this.peers.size;
        this.saveRooms();
      }
    });

    this.hostPeer.on('disconnected', () => {
      console.log('[LIVE] Host peer disconnected, attempting reconnect...');
      this.hostPeer.reconnect();
    });

    const me = window.APP && APP.currentUser();
    this.currentRoom = this.createRoom(me?.name || 'Broadcaster', title, '', 'p2p');
    this.currentRoom.peerId = peerId;
    this.saveRooms();
    this.state = 'broadcasting';
    const fab = document.getElementById('live-fab');
    if (fab) fab.classList.add('active');
    return this.currentRoom;
  },

  async watchPeer(peerId, videoEl) {
    await this.ensurePeer();
    
    // Create a unique peer ID for this viewer
    const viewerId = 'gzvb_viewer_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
    
    this.viewerPeer = new window.Peer(viewerId, this.iceConfig());
    
    await new Promise((resolve, reject) => {
      this.viewerPeer.on('open', () => {
        console.log('[LIVE] Viewer peer opened');
        resolve();
      });
      this.viewerPeer.on('error', err => {
        console.error('[LIVE] Viewer peer error:', err);
        reject(err);
      });
      setTimeout(() => reject(new Error('Could not reach the live server')), 15000);
    });

    // When host calls us with their stream, answer and display it
    this.viewerPeer.on('call', call => {
      console.log('[LIVE] Received call from host');
      call.answer(); // Answer without sending stream back
      
      call.on('stream', remoteStream => {
        console.log('[LIVE] Received host stream');
        if (videoEl) {
          videoEl.srcObject = remoteStream;
          videoEl.play().catch(e => console.warn('[LIVE] Auto-play blocked:', e));
        }
      });
      
      call.on('close', () => {
        console.log('[LIVE] Host call closed');
        if (videoEl) {
          videoEl.srcObject = null;
        }
      });
      
      call.on('error', err => {
        console.error('[LIVE] Call error:', err);
      });
    });

    // Connect to the host peer
    console.log('[LIVE] Connecting to host peer:', peerId);
    const conn = this.viewerPeer.connect(peerId);
    
    conn.on('open', () => {
      console.log('[LIVE] Connected to host');
    });
    
    conn.on('error', err => {
      console.error('[LIVE] Connection error:', err);
    });

    this.state = 'viewing';
  },

  autoJoinFromUrl() {
    const params = new URLSearchParams(location.search);
    const peer = params.get('peer');
    if (!peer || !location.pathname.endsWith('live.html')) return;
    // live.html script also handles this; keep a late fallback
    window.addEventListener('gzvm:join-peer', () => {});
  },

  renderBroadcastButton() {
    if (document.getElementById('live-fab')) return;
    const fab = document.createElement('button');
    fab.id = 'live-fab';
    fab.className = 'live-fab';
    fab.innerHTML = '📡';
    fab.title = 'Start a live stream';
    fab.setAttribute('aria-label', 'Start a live stream');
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
          z-index: 90;
        }
        .live-fab.active { animation: livePulse 1.5s infinite; }
        @keyframes livePulse {
          0%,100% { box-shadow: 0 12px 0 0 rgba(0,0,0,0.35), 0 0 30px rgba(255,59,107,0.6); }
          50% { box-shadow: 0 12px 0 0 rgba(0,0,0,0.35), 0 0 50px rgba(255,59,107,1); }
        }
        .stream-modal-grid { display:grid; grid-template-columns:1fr 1fr; gap:1rem; margin-top:1rem; }
        @media (max-width:700px){ .stream-modal-grid{grid-template-columns:1fr} }
        .stream-choice { background:var(--c-deeper); border:2px solid rgba(255,255,255,0.1); border-radius:12px; padding:1.2rem; cursor:pointer; text-align:center; }
        .stream-choice:hover { border-color:var(--c-primary); }
        .stream-choice .icon { font-size:2.5rem; }
        .video-preview { width:100%; background:#000; border-radius:8px; aspect-ratio:16/9; object-fit:cover; }
        .live-room-card { position:relative; background:var(--c-card); border:2px solid var(--c-danger); border-radius:12px; padding:1rem; margin-bottom:.8rem; }
        .live-room-card .live-pill { position:absolute; top:10px; right:10px; background:var(--c-danger); color:#fff; padding:.2rem .6rem; border-radius:4px; font-size:.7rem; font-weight:800; }
        .share-link { width:100%; padding:.6rem; border-radius:8px; background:#000; color:#00ff88; border:1px solid rgba(255,255,255,.1); font-size:.8rem; }
      `;
      document.head.appendChild(style);
    }
  },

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
          <div class="stream-choice" id="choose-p2p"><div class="icon">🏐</div><h4>Stream from my camera</h4><p>Anyone with the watch link can join.</p></div>
          <div class="stream-choice" id="choose-external"><div class="icon">📺</div><h4>YouTube / Twitch / Facebook</h4><p>Paste a public watch URL.</p></div>
        </div>
        <div id="p2p-panel" style="display:none;margin-top:1.2rem">
          <div class="form-group"><label>Stream title</label><input id="p2p-title" class="form-control" placeholder="e.g. Lilongwe practice"></div>
          <button class="btn btn-primary" id="start-camera-live">📹 Go Live from camera</button>
          <video id="local-preview" class="video-preview" autoplay muted playsinline style="margin-top:.8rem;display:none"></video>
          <div id="share-wrap" style="display:none;margin-top:.8rem">
            <label class="muted" style="font-size:.8rem">SHARE THIS WATCH LINK</label>
            <input id="share-link" class="share-link" readonly>
            <button class="btn btn-accent btn-sm" id="copy-share" style="margin-top:.4rem">📋 Copy watch link</button>
            <p class="muted" style="font-size:.8rem;margin-top:.4rem">Send it in chat, WhatsApp or SMS. The other person taps it and the stream plays.</p>
          </div>
          <button class="btn btn-ghost btn-sm" id="end-broadcast" style="margin-top:1rem;display:none">⏹ End Broadcast</button>
        </div>
        <div id="external-panel" style="display:none;margin-top:1.2rem">
          <div class="form-group"><label>Title</label><input id="ext-title" class="form-control"></div>
          <div class="form-group"><label>Service</label>
            <select id="ext-service" class="form-control"><option>YouTube Live</option><option>Twitch</option><option>Facebook Live</option><option>Other</option></select>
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
    document.getElementById('choose-p2p').onclick = () => {
      document.getElementById('p2p-panel').style.display = 'block';
      document.getElementById('external-panel').style.display = 'none';
    };
    document.getElementById('choose-external').onclick = () => {
      document.getElementById('p2p-panel').style.display = 'none';
      document.getElementById('external-panel').style.display = 'block';
    };
    if (mode === 'p2p') document.getElementById('choose-p2p').click();
    if (mode === 'external') document.getElementById('choose-external').click();

    document.getElementById('start-camera-live').addEventListener('click', async () => {
      try {
        const title = document.getElementById('p2p-title').value.trim() || 'Live stream';
        document.getElementById('start-camera-live').disabled = true;
        document.getElementById('start-camera-live').textContent = 'Connecting…';
        const room = await this.startCameraBroadcast(title);
        const preview = document.getElementById('local-preview');
        preview.srcObject = this.localStream;
        preview.style.display = 'block';
        const link = this.watchUrl(room);
        document.getElementById('share-link').value = link;
        document.getElementById('share-wrap').style.display = 'block';
        document.getElementById('end-broadcast').style.display = 'inline-flex';
        APP.toast('You are live — copy the watch link', 'success');
        this.renderActiveRooms();
      } catch (e) {
        document.getElementById('start-camera-live').disabled = false;
        document.getElementById('start-camera-live').textContent = '📹 Go Live from camera';
        APP.toast(e.message || 'Could not go live', 'error');
      }
    });
    document.getElementById('copy-share').addEventListener('click', () => {
      const v = document.getElementById('share-link').value;
      navigator.clipboard.writeText(v).then(() => APP.toast('Watch link copied', 'success'));
    });
    document.getElementById('end-broadcast').addEventListener('click', () => { this.endBroadcast(); modal.remove(); });
    document.getElementById('start-external').addEventListener('click', () => {
      const title = document.getElementById('ext-title').value.trim() || 'Live Stream';
      const url = document.getElementById('ext-url').value.trim();
      if (!url) return APP.toast('Paste your stream URL', 'error');
      const me = APP.currentUser();
      this.currentRoom = this.createRoom(me?.name || 'Broadcaster', title, url, 'external');
      this.currentRoom.externalUrl = url;
      this.currentRoom.service = document.getElementById('ext-service').value;
      this.saveRooms();
      this.state = 'broadcasting';
      document.getElementById('live-fab')?.classList.add('active');
      APP.toast('You are live', 'success');
      modal.remove();
    });
    this.renderActiveRooms();
  },

  endBroadcast() {
    if (this.currentRoom) { this.endRoom(this.currentRoom.id); this.currentRoom = null; }
    this.stopCamera();
    this.state = 'idle';
    document.getElementById('live-fab')?.classList.remove('active');
    APP.toast('Stream ended', 'info');
  },

  cleanup() { 
    this.stopCamera();
    if (this.syncInterval) {
      clearInterval(this.syncInterval);
    }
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
      return `<div class="live-room-card">
        <div class="live-pill">LIVE</div>
        <h4>${APP.escapeHtml(r.title)}</h4>
        <p class="muted" style="font-size:.85rem">🎤 ${APP.escapeHtml(r.host)} · ${APP.escapeHtml(r.type === 'external' ? (r.service || 'External') : 'Camera')}</p>
        <div style="display:flex;gap:.4rem;margin-top:.6rem;flex-wrap:wrap">
          <a class="btn btn-primary btn-sm" href="${href}">▶ Watch</a>
          <button class="btn btn-ghost btn-sm" data-copy-link="${href}">📋 Copy link</button>
          ${this.currentRoom && this.currentRoom.id === r.id ? `<button class="btn btn-ghost btn-sm" onclick="LIVE.endBroadcast()">⏹ End</button>` : ''}
        </div>
      </div>`;
    }).join('');
    wrap.querySelectorAll('[data-copy-link]').forEach(b => {
      b.addEventListener('click', () => {
        const abs = new URL(b.getAttribute('data-copy-link'), location.href).href;
        navigator.clipboard.writeText(abs).then(() => APP.toast('Copied', 'success'));
      });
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
/* =========================================================
   Volleyball Yathu — Core App Logic
   Storage layer + utilities + shared UI
   ========================================================= */

const APP = {
  name: 'Volleyball Yathu',
  short: 'VY',
  storageKey: 'vy_data_v2',

  // ---------- DATA LAYER ----------
  data: {
    users: [],
    players: [],
    teams: [],
    matches: [],
    bookings: [],
    highlights: [],
    donations: [],
    chat: [],
    feedback: [],
    strategy: [],
    notifications: [],
    liveRooms: [],
    videos: [],
    scorePad: { home: 0, away: 0, sets: [] }
  },

  load() {
    try {
      const raw = localStorage.getItem(this.storageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        this.data = { ...this.data, ...parsed };
      }
    } catch (e) { console.warn('Storage load failed', e); }
  },

  save() {
    try { localStorage.setItem(this.storageKey, JSON.stringify(this.data)); }
    catch (e) { console.warn('Storage save failed', e); }
  },

  uid() { return 'id_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8); },

  hash(s) {
    let h = 0;
    for (let i = 0; i < s.length; i++) { h = (h << 5) - h + s.charCodeAt(i); h |= 0; }
    return 'h_' + Math.abs(h);
  },

  fmtDate(d) {
    if (!d) return 'TBD';
    const dt = new Date(d);
    return dt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  },

  fmtTime(d) {
    const dt = new Date(d);
    return dt.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  },

  countdown(target) {
    const t = new Date(target).getTime();
    const now = Date.now();
    const diff = Math.max(0, t - now);
    const d = Math.floor(diff / 86400000);
    const h = Math.floor((diff % 86400000) / 3600000);
    const m = Math.floor((diff % 3600000) / 60000);
    const s = Math.floor((diff % 60000) / 1000);
    return { d, h, m, s, total: diff };
  },

  currentUser() {
    const id = sessionStorage.getItem('vy_user');
    return this.data.users.find(u => u.id === id) || null;
  },

  login(email, password) {
    const u = this.data.users.find(x => x.email.toLowerCase() === email.toLowerCase());
    if (!u) throw new Error('No account with that email');
    if (u.passwordHash !== this.hash(password)) throw new Error('Wrong password');
    sessionStorage.setItem('vy_user', u.id);
    return u;
  },

  logout() { sessionStorage.removeItem('vy_user'); },

  register({ name, email, password, role }) {
    if (this.data.users.some(u => u.email.toLowerCase() === email.toLowerCase()))
      throw new Error('Email already registered');
    const user = {
      id: this.uid(),
      name, email, role: role || 'player',
      passwordHash: this.hash(password),
      createdAt: new Date().toISOString()
    };
    this.data.users.push(user);
    this.save();
    sessionStorage.setItem('vy_user', user.id);
    return user;
  },

  toast(message, type = 'info') {
    let stack = document.querySelector('.toast-stack');
    if (!stack) {
      stack = document.createElement('div');
      stack.className = 'toast-stack';
      document.body.appendChild(stack);
    }
    const t = document.createElement('div');
    t.className = 'toast ' + type;
    t.textContent = message;
    stack.appendChild(t);
    setTimeout(() => {
      t.style.opacity = '0';
      t.style.transform = 'translateX(120%)';
      t.style.transition = 'all 0.3s';
      setTimeout(() => t.remove(), 300);
    }, 3500);
  },

  renderNavbar() {
    const nav = document.querySelector('.nav');
    if (!nav) return;
    const user = this.currentUser();
    const links = [
      { href: 'index.html', label: 'Home' },
      { href: 'training.html', label: 'Training' },
      { href: 'live.html', label: 'Live' },
      { href: 'videos.html', label: 'Videos' },
      { href: 'teams.html', label: 'Teams' },
      { href: 'leaderboard.html', label: 'Leaderboard' },
      { href: 'matches.html', label: 'Matches' },
      { href: 'register.html', label: 'Register' },
      { href: 'donate.html', label: 'Donate' },
    ];
    const currentPage = location.pathname.split('/').pop() || 'index.html';
    nav.innerHTML = `
      <div class="container nav-inner">
        <a class="brand" href="index.html">
          <img src="logo.jpg" alt="Volleyball Yathu logo" class="brand-logo" onerror="this.style.display='none'; this.nextElementSibling.style.display='grid';">
          <div class="logo" style="display:none;">🏐</div>
          <div>
            VOLLEYBALL <span class="gradient-text">YATHU</span>
            <small>MALAWI</small>
          </div>
        </a>
        <button class="nav-toggle" aria-label="Open menu">☰</button>
        <ul class="nav-links">
          ${links.map(l => `<li><a href="${l.href}" class="${currentPage === l.href ? 'active' : ''}">${l.label}</a></li>`).join('')}
          ${user
            ? `<li><a href="locker.html" class="${currentPage === 'locker.html' ? 'active' : ''}">🔒 Locker</a></li>
               <li><a href="#" id="logout-btn">Logout</a></li>`
            : `<li><a href="login.html" class="${currentPage === 'login.html' ? 'active' : ''}">Login</a></li>`
          }
        </ul>
      </div>
    `;
    const toggle = nav.querySelector('.nav-toggle');
    const linksEl = nav.querySelector('.nav-links');
    if (toggle) toggle.addEventListener('click', () => linksEl.classList.toggle('open'));
    const lo = nav.querySelector('#logout-btn');
    if (lo) lo.addEventListener('click', e => { e.preventDefault(); this.logout(); this.toast('Logged out', 'success'); setTimeout(() => location.href = 'index.html', 500); });
  },

  renderFooter() {
    const f = document.querySelector('.footer');
    if (!f) return;
    f.innerHTML = `
      <div class="container">
        <div class="footer-grid">
          <div>
            <h4>${this.name}</h4>
            <p class="muted" style="font-size:0.9rem">Empowering the next generation of Malawian volleyball athletes. Train hard. Play smart. Rise together.</p>
            <div style="margin-top:0.8rem; display:flex; gap:0.5rem;">
              <a href="#" aria-label="Facebook">📘</a>
              <a href="#" aria-label="Instagram">📸</a>
              <a href="#" aria-label="TikTok">🎵</a>
              <a href="#" aria-label="YouTube">▶️</a>
            </div>
          </div>
          <div>
            <h4>Quick Links</h4>
            <ul>
              <li><a href="training.html">Training Tips</a></li>
              <li><a href="teams.html">Teams</a></li>
              <li><a href="leaderboard.html">Leaderboard</a></li>
              <li><a href="matches.html">Book a Match</a></li>
              <li><a href="register.html">Player Registration</a></li>
              <li><a href="donate.html">Donate</a></li>
            </ul>
          </div>
          <div>
            <h4>For Teams</h4>
            <ul>
              <li><a href="locker.html">Coach Locker Room</a></li>
              <li><a href="register.html">Team Sign Up</a></li>
              <li><a href="matches.html">Match Booking</a></li>
              <li><a href="live.html">Live Streaming</a></li>
            </ul>
          </div>
          <div>
            <h4>Contact</h4>
            <ul>
              <li>📍 Lilongwe, Malawi</li>
              <li>📍 Lilongwe District · Blantyre District · Mzuzu</li>
              <li>📞 0888 58 96 92</li>
              <li>📞 +265 888 58 96 92</li>
              <li>✉️ volleyballyathu@gmail.com</li>
              <li>⏰ Always Open</li>
            </ul>
          </div>
        </div>
        <div class="footer-bottom">
          © ${new Date().getFullYear()} ${this.name}. All rights reserved. Built with 🏐 for the under-25 community.
        </div>
      </div>
    `;
  },

  renderBackground() {
    if (document.querySelector('.scene-3d')) return;
    const scene = document.createElement('div');
    scene.className = 'scene-3d';
    document.body.prepend(scene);
    if (window.innerWidth > 600) {
      const ball = document.createElement('div');
      ball.className = 'ball-3d';
      document.body.appendChild(ball);
    }
  },

  renderTicker(containerSel = '.ticker-track') {
    const el = document.querySelector(containerSel);
    if (!el) return;
    const items = [];
    const recent = this.data.matches.filter(m => m.status === 'completed').slice(-6);
    recent.forEach(m => {
      const winner = m.score.home > m.score.away ? m.homeTeam : m.awayTeam;
      const cls = m.score.home > m.score.away ? 'win' : (m.score.home < m.score.away ? 'loss' : 'draw');
      items.push(`<span class="${cls}">🏐 ${m.homeTeam} ${m.score.home} - ${m.score.away} ${m.awayTeam} → ${winner} wins!</span>`);
    });
    if (items.length === 0) {
      el.innerHTML = '<span>🏐 Welcome to Volleyball Yathu — register a team to get results on the board!</span><span>🏐 Welcome to Volleyball Yathu — register a team to get results on the board!</span>';
    } else {
      el.innerHTML = items.join('') + items.join('');
    }
  },

  initChat() {
    const fab = document.createElement('button');
    fab.className = 'chat-fab';
    fab.innerHTML = '💬';
    fab.title = 'Open chat';
    fab.setAttribute('aria-label', 'Open chat');

    const panel = document.createElement('div');
    panel.className = 'chat-panel';
    panel.innerHTML = `
      <div class="chat-header">
        <span>🏐 Team Chat</span>
        <button aria-label="Close chat">✕</button>
      </div>
      <div class="chat-body"></div>
      <form class="chat-input">
        <input type="text" placeholder="Type a message..." maxlength="300" required>
        <button type="submit">Send</button>
      </form>
    `;
    document.body.appendChild(fab);
    document.body.appendChild(panel);

    const body = panel.querySelector('.chat-body');
    const input = panel.querySelector('input');
    const form = panel.querySelector('form');

    const render = () => {
      const me = this.currentUser();
      body.innerHTML = this.data.chat.slice(-50).map(m => {
        const isMe = me && m.userId === me.id;
        return `<div class="chat-msg ${isMe ? 'me' : ''}">
          <div class="who">${m.user}</div>
          <div>${this.escapeHtml(m.text)}</div>
        </div>`;
      }).join('');
      body.scrollTop = body.scrollHeight;
    };

    fab.addEventListener('click', () => {
      panel.classList.toggle('open');
      if (panel.classList.contains('open')) render();
    });
    panel.querySelector('.chat-header button').addEventListener('click', () => panel.classList.remove('open'));

    form.addEventListener('submit', e => {
      e.preventDefault();
      const me = this.currentUser();
      const name = me ? me.name : (localStorage.getItem('vy_chat_name') || ('Guest_' + Math.floor(Math.random() * 999)));
      if (!me) localStorage.setItem('vy_chat_name', name);
      const text = input.value.trim();
      if (!text) return;
      this.data.chat.push({ id: this.uid(), userId: me?.id, user: name, text, time: Date.now() });
      if (this.data.chat.length > 200) this.data.chat = this.data.chat.slice(-200);
      this.save();
      input.value = '';
      render();
    });
  },

  escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  },

  attachTilt(selector = '.card-3d') {
    document.querySelectorAll(selector).forEach(card => {
      card.addEventListener('mousemove', e => {
        const r = card.getBoundingClientRect();
        const x = e.clientX - r.left;
        const y = e.clientY - r.top;
        const rx = ((y / r.height) - 0.5) * -8;
        const ry = ((x / r.width) - 0.5) * 8;
        card.style.setProperty('--rx', rx + 'deg');
        card.style.setProperty('--ry', ry + 'deg');
      });
      card.addEventListener('mouseleave', () => {
        card.style.setProperty('--rx', '0deg');
        card.style.setProperty('--ry', '0deg');
      });
    });
  },

  async init() {
    if (this.__booted) return;
    this.__booted = true;
    this.load();
    this.renderBackground();
    this.renderNavbar();
    this.renderFooter();
    this.initChat();
    if (window.LIVE) LIVE.init();
    if (window.SYNC) {
      await SYNC.init();
      SYNC.installSaveHook();
      window.addEventListener('gzvm:sync', () => {
        this.renderTicker();
        window.dispatchEvent(new CustomEvent('gzvm:refresh'));
      });
    }
  },

  publicHighlights: [
    { id: 'ph1', title: 'Best Volleyball Spikes 2024', channel: 'Sports Arena', videoId: 'k3hAkv3Gf50', category: 'spikes', duration: '8:12' },
    { id: 'ph2', title: 'Incredible Volleyball Saves', channel: 'Volley Highlights', videoId: 'F6W-b3iAIkM', category: 'saves', duration: '6:45' },
    { id: 'ph3', title: 'Top 10 Volleyball Serves', channel: 'Volleyball World', videoId: 'l1cD9LMbcwE', category: 'serves', duration: '5:20' },
    { id: 'ph4', title: 'Monster Blocks Compilation', channel: 'Block Party', videoId: 'A8A5QxqDYzw', category: 'blocks', duration: '7:33' },
    { id: 'ph5', title: 'Volleyball Setting Masterclass', channel: 'Coach Insights', videoId: 'jS4nD5b3GCA', category: 'sets', duration: '9:15' },
    { id: 'ph6', title: 'African Volleyball Championship Highlights', channel: 'CAVB', videoId: 'M7lc1UVf-VE', category: 'matches', duration: '10:48' }
  ],

  embedUrl(videoId) {
    return `https://www.youtube.com/embed/${videoId}?autoplay=0&rel=0&modestbranding=1`;
  },

  thumbUrl(videoId) {
    return `https://img.youtube.com/vi/${videoId}/mqdefault.jpg`;
  }
};

APP.load();
window.APP = APP;

(function () {
  const start = () => { APP.init(); };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();
/* =========================================================
   Extra site UX — theme, cookies, search, a11y, forms, FAQ
   ========================================================= */
const EXTRAS = {
  updated: '25 Aug 2026',
  pages: [
    { title: 'Home', href: 'index.html', keys: 'train play rise countdown score pad map highlights' },
    { title: 'Training', href: 'training.html', keys: 'serve spike pass set block fitness drills' },
    { title: 'Live', href: 'live.html', keys: 'stream watch highlights reel go live camera' },
    { title: 'Videos', href: 'videos.html', keys: 'upload video highlights training match replay community' },
    { title: 'Teams', href: 'teams.html', keys: 'roster city coach logo' },
    { title: 'Leaderboard', href: 'leaderboard.html', keys: 'rank points mvp players stats' },
    { title: 'Matches', href: 'matches.html', keys: 'book fixture schedule results practice' },
    { title: 'Register', href: 'register.html', keys: 'player team signup waiver medical' },
    { title: 'Donate', href: 'donate.html', keys: 'support money mwk fundraiser' },
    { title: 'Login', href: 'login.html', keys: 'account sign in coach' },
    { title: 'Locker', href: 'locker.html', keys: 'coach strategy feedback roster' }
  ],
  faqs: [
    { q: 'Who can join Volleyball Yathu?', a: 'Players under 25. You must be 13+ to register, and 18+ (or have a guardian) to sign the waiver.' },
    { q: 'How do I watch a live stream?', a: 'Open Live, or tap a Watch link someone shared. Camera streams use a direct watch link — no codes to copy.' },
    { q: 'How do I book a match?', a: 'Log in, go to Matches, tap Book a Match, pick your team, venue and time.' },
    { q: 'Is my data private?', a: 'Profile photos and scores stay in your browser unless league sync is configured by an admin. Medical forms are only for coaches.' },
    { q: 'How do donations work?', a: 'Choose an amount in MWK and a payment method. You\'ll get an on-screen confirmation. Funds go to gear, transport and court hire.' }
  ],

  init() {
    this.captureUtm();
    this.skipLink();
    this.loader();
    this.themeToggle();
    this.search();
    this.backToTop();
    this.cookieBanner();
    this.passwordToggles();
    this.copyButtons();
    this.formHelpers();
    this.faq();
    this.floatingContact();
    this.lastUpdated();
    this.scoreProgress();
    this.markMain();
  },

  captureUtm() {
    const p = new URLSearchParams(location.search);
    const utm = {};
    ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'].forEach(k => {
      if (p.get(k)) utm[k] = p.get(k);
    });
    if (Object.keys(utm).length) {
      sessionStorage.setItem('gzvm_utm', JSON.stringify(utm));
    }
  },
  getUtm() {
    try { return JSON.parse(sessionStorage.getItem('gzvm_utm') || '{}'); } catch { return {}; }
  },

  skipLink() {
    if (document.querySelector('.skip-link')) return;
    const a = document.createElement('a');
    a.className = 'skip-link';
    a.href = '#main';
    a.textContent = 'Skip to content';
    document.body.prepend(a);
  },
  markMain() {
    const m = document.querySelector('main');
    if (m && !m.id) m.id = 'main';
  },

  loader() {
    if (document.getElementById('page-loader')) return;
    const bar = document.createElement('div');
    bar.id = 'top-progress';
    document.body.appendChild(bar);
    requestAnimationFrame(() => { bar.style.width = '70%'; });
    const el = document.createElement('div');
    el.id = 'page-loader';
    el.innerHTML = '<div class="loader-ball" aria-hidden="true"></div>';
    document.body.appendChild(el);
    window.addEventListener('load', () => {
      bar.style.width = '100%';
      el.classList.add('done');
      setTimeout(() => bar.remove(), 400);
    });
    setTimeout(() => { el.classList.add('done'); bar.style.width = '100%'; }, 1800);
  },

  themeToggle() {
    const saved = localStorage.getItem('gzvm_theme');
    if (saved) document.documentElement.setAttribute('data-theme', saved);
    const btn = document.createElement('button');
    btn.className = 'theme-toggle';
    btn.type = 'button';
    btn.title = 'Toggle light / dark';
    btn.setAttribute('aria-label', 'Toggle colour theme');
    const sync = () => {
      const light = document.documentElement.getAttribute('data-theme') === 'light';
      btn.textContent = light ? '☀️' : '🌙';
    };
    sync();
    btn.addEventListener('click', () => {
      const next = document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
      document.documentElement.setAttribute('data-theme', next);
      localStorage.setItem('gzvm_theme', next);
      sync();
    });
    this.placeInNav(btn);
  },

  search() {
    const btn = document.createElement('button');
    btn.className = 'search-toggle';
    btn.type = 'button';
    btn.textContent = '⌕';
    btn.title = 'Search the site';
    btn.setAttribute('aria-label', 'Search');
    const overlay = document.createElement('div');
    overlay.id = 'search-overlay';
    overlay.innerHTML = `<div class="box">
      <input id="site-search-input" class="form-control" type="search" placeholder="Search pages, training, teams…" autofocus>
      <div id="search-results"></div>
      <p class="muted" style="font-size:0.8rem;margin-top:0.6rem">Esc to close</p>
    </div>`;
    document.body.appendChild(overlay);
    const render = (q) => {
      const needle = (q || '').toLowerCase().trim();
      const hits = this.pages.filter(p =>
        !needle || p.title.toLowerCase().includes(needle) || p.keys.includes(needle)
      );
      document.getElementById('search-results').innerHTML = hits.map(p =>
        `<a href="${p.href}"><strong>${p.title}</strong><div class="muted" style="font-size:0.8rem">${p.keys}</div></a>`
      ).join('') || '<p class="muted">No matches</p>';
    };
    const open = () => { overlay.classList.add('open'); const i = document.getElementById('site-search-input'); i.value = ''; render(''); setTimeout(() => i.focus(), 50); };
    const close = () => overlay.classList.remove('open');
    btn.addEventListener('click', open);
    overlay.addEventListener('click', e => { if (e.target === overlay) close(); });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') close();
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') { e.preventDefault(); open(); }
    });
    overlay.addEventListener('input', e => { if (e.target.id === 'site-search-input') render(e.target.value); });
    this.placeInNav(btn);
  },

  placeInNav(el) {
    const tryPlace = () => {
      const inner = document.querySelector('.nav-inner');
      if (!inner) return false;
      const toggle = inner.querySelector('.nav-toggle');
      if (toggle) inner.insertBefore(el, toggle);
      else inner.appendChild(el);
      return true;
    };
    if (!tryPlace()) setTimeout(tryPlace, 300);
  },

  backToTop() {
    const b = document.createElement('button');
    b.id = 'to-top';
    b.type = 'button';
    b.textContent = '↑';
    b.title = 'Back to top';
    b.setAttribute('aria-label', 'Back to top');
    b.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
    document.body.appendChild(b);
    window.addEventListener('scroll', () => b.classList.toggle('show', window.scrollY > 400), { passive: true });
  },

  cookieBanner() {
    if (localStorage.getItem('gzvm_cookies')) return;
    const bar = document.createElement('div');
    bar.className = 'cookie-banner';
    bar.innerHTML = `<p>We use a few cookies to remember your theme and keep the site working. No ads.</p>
      <button class="btn btn-primary btn-sm" id="cookie-ok">OK</button>
      <button class="btn btn-ghost btn-sm" id="cookie-no">Decline</button>`;
    document.body.appendChild(bar);
    const done = (v) => { localStorage.setItem('gzvm_cookies', v); bar.remove(); };
    bar.querySelector('#cookie-ok').addEventListener('click', () => done('ok'));
    bar.querySelector('#cookie-no').addEventListener('click', () => done('no'));
  },

  passwordToggles() {
    document.querySelectorAll('input[type="password"]').forEach(input => {
      if (input.closest('.pw-wrap')) return;
      const wrap = document.createElement('div');
      wrap.className = 'pw-wrap';
      input.parentNode.insertBefore(wrap, input);
      wrap.appendChild(input);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pw-toggle';
      btn.textContent = 'Show';
      btn.addEventListener('click', () => {
        const show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        btn.textContent = show ? 'Hide' : 'Show';
      });
      wrap.appendChild(btn);
    });
  },

  copyButtons() {
    document.querySelectorAll('code, [data-copy]').forEach(el => {
      if (el.dataset.copyBound) return;
      el.dataset.copyBound = '1';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'copy-btn-inline';
      btn.textContent = 'Copy';
      btn.addEventListener('click', () => {
        const text = el.getAttribute('data-copy') || el.textContent;
        navigator.clipboard.writeText(text).then(() => {
          btn.textContent = 'Copied';
          if (window.APP) APP.toast('Copied', 'success');
          setTimeout(() => btn.textContent = 'Copy', 1500);
        });
      });
      el.after(btn);
    });
  },

  formHelpers() {
    document.querySelectorAll('form').forEach(form => {
      if (form.dataset.extrasBound) return;
      form.dataset.extrasBound = '1';
      form.addEventListener('submit', () => {
        const utm = this.getUtm();
        if (Object.keys(utm).length) {
          let f = form.querySelector('input[name="utm"]');
          if (!f) { f = document.createElement('input'); f.type = 'hidden'; f.name = 'utm'; form.appendChild(f); }
          f.value = JSON.stringify(utm);
        }
      });
    });
  },

  confirm(message) {
    return new Promise(resolve => {
      const existing = document.getElementById('confirm-modal');
      if (existing) existing.remove();
      const m = document.createElement('div');
      m.id = 'confirm-modal';
      m.className = 'modal-backdrop open';
      m.innerHTML = `<div class="modal" style="max-width:420px">
        <h3>Please confirm</h3>
        <p class="muted">${message}</p>
        <div style="display:flex;gap:0.5rem;margin-top:1rem;justify-content:flex-end">
          <button class="btn btn-ghost btn-sm" data-no>Cancel</button>
          <button class="btn btn-primary btn-sm" data-yes>Confirm</button>
        </div>
      </div>`;
      document.body.appendChild(m);
      m.querySelector('[data-no]').addEventListener('click', () => { m.remove(); resolve(false); });
      m.querySelector('[data-yes]').addEventListener('click', () => { m.remove(); resolve(true); });
      m.addEventListener('click', e => { if (e.target === m) { m.remove(); resolve(false); } });
    });
  },

  showSuccess(form, title, body) {
    let box = form.parentNode.querySelector('.form-success');
    if (!box) {
      box = document.createElement('div');
      box.className = 'form-success';
      form.parentNode.appendChild(box);
    }
    box.innerHTML = `<div class="icon">✅</div><h3>${title}</h3><p class="muted">${body}</p>`;
    box.classList.add('show');
    form.style.display = 'none';
  },

  faq() {
    if (document.getElementById('site-faq')) return;
    const footer = document.querySelector('footer');
    if (!footer) return;
    const sec = document.createElement('section');
    sec.id = 'site-faq';
    sec.innerHTML = `<div class="container">
      <div class="section-title"><span class="badge">FAQ</span><h2>Questions</h2></div>
      <div class="faq-list">${this.faqs.map((f, i) =>
        `<div class="faq-item"><button type="button" aria-expanded="false">${f.q}</button><div class="faq-body">${f.a}</div></div>`
      ).join('')}</div>
    </div>`;
    footer.parentNode.insertBefore(sec, footer);
    sec.querySelectorAll('.faq-item button').forEach(btn => {
      btn.addEventListener('click', () => {
        const item = btn.parentElement;
        const open = item.classList.toggle('open');
        btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      });
    });
  },

  floatingContact() {
    if (document.getElementById('contact-fab')) return;
    const fab = document.createElement('button');
    fab.id = 'contact-fab';
    fab.className = 'contact-fab';
    fab.type = 'button';
    fab.title = 'Contact us';
    fab.setAttribute('aria-label', 'Contact');
    fab.textContent = '✉️';
    const panel = document.createElement('div');
    panel.className = 'contact-panel';
    panel.innerHTML = `<h3>Contact</h3>
      <p class="muted" style="font-size:0.85rem">Lilongwe, Malawi · 0888 58 96 92 · volleyballyathu@gmail.com</p>
      <form id="contact-form">
        <div class="form-group"><label>Name</label><input class="form-control" name="name" required></div>
        <div class="form-group"><label>Email</label><input class="form-control" type="email" name="email" required></div>
        <div class="form-group"><label>Message</label><textarea class="form-control" name="msg" required></textarea></div>
        <button class="btn btn-primary btn-block btn-sm" type="submit">Send</button>
      </form>`;
    document.body.appendChild(fab);
    document.body.appendChild(panel);
    fab.addEventListener('click', () => panel.classList.toggle('open'));
    panel.querySelector('#contact-form').addEventListener('submit', e => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const body = encodeURIComponent(`${fd.get('msg')}\n\nFrom: ${fd.get('name')} <${fd.get('email')}>`);
      location.href = `mailto:volleyballyathu@gmail.com?subject=${encodeURIComponent('VY contact')}&body=${body}`;
      this.showSuccess(e.target, 'Ready to send', 'Your email app should open. We usually reply within 2 days.');
    });
  },

  lastUpdated() {
    const f = document.querySelector('.footer-bottom');
    if (!f || f.querySelector('.updated-stamp')) return;
    const s = document.createElement('div');
    s.className = 'updated-stamp';
    s.textContent = 'Last updated ' + this.updated;
    f.appendChild(s);
  },

  scoreProgress() {
    const home = document.getElementById('sp-home');
    const away = document.getElementById('sp-away');
    if (!home || !away) return;
    const wrap = document.createElement('div');
    wrap.innerHTML = `<div class="set-progress" title="Points toward 25"><span id="sp-bar-home"></span></div>
      <div class="set-progress" title="Points toward 25"><span id="sp-bar-away"></span></div>`;
    const sets = document.getElementById('sp-sets');
    if (sets) sets.parentNode.insertBefore(wrap, sets);
    const tick = () => {
      const h = Math.min(100, (parseInt(home.textContent) || 0) / 25 * 100);
      const a = Math.min(100, (parseInt(away.textContent) || 0) / 25 * 100);
      const bh = document.getElementById('sp-bar-home');
      const ba = document.getElementById('sp-bar-away');
      if (bh) bh.style.width = h + '%';
      if (ba) ba.style.width = a + '%';
    };
    new MutationObserver(tick).observe(home, { childList: true, characterData: true, subtree: true });
    new MutationObserver(tick).observe(away, { childList: true, characterData: true, subtree: true });
    tick();
  }
};

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => EXTRAS.init());
} else {
  EXTRAS.init();
}
window.EXTRAS = EXTRAS;
/* =========================================================
   SEO & Performance Enhancements
   ========================================================= */

const SEO = {
  init() {
    this.disableRightClick();
    this.addBreadcrumbs();
    this.addLocalBusinessSchema();
    this.addInternalLinks();
    this.fixImageAltText();
    this.removePlaceholderTexts();
    this.addSkipNavigation();
    this.fixConsoleErrors();
  },

  // Disable right-click context menu
  disableRightClick() {
    document.addEventListener('contextmenu', (e) => {
      // Only disable on non-input elements
      if (!e.target.closest('input, textarea, select, [contenteditable]')) {
        e.preventDefault();
        // Show custom message
        const msg = document.createElement('div');
        msg.style.cssText = `
          position: fixed;
          top: 50%;
          left: 50%;
          transform: translate(-50%, -50%);
          background: var(--c-card, #12203b);
          color: var(--c-text, #f5f7fb);
          padding: 20px 30px;
          border-radius: 12px;
          box-shadow: 0 20px 40px rgba(0,0,0,0.5);
          z-index: 10000;
          font-size: 16px;
          text-align: center;
          border: 1px solid rgba(255,255,255,0.1);
        `;
        msg.innerHTML = '🏐 Content protected by <strong>Gen Z Volleyball Malawi</strong>';
        document.body.appendChild(msg);
        setTimeout(() => msg.remove(), 2000);
      }
    });
  },

  // Add breadcrumb navigation
  addBreadcrumbs() {
    const main = document.querySelector('main');
    if (!main) return;

    const pageName = document.title.split('—')[0].trim() || 'Home';
    const breadcrumbs = document.createElement('nav');
    breadcrumbs.setAttribute('aria-label', 'Breadcrumb');
    breadcrumbs.className = 'breadcrumb-nav';
    breadcrumbs.innerHTML = `
      <div class="container">
        <ol class="breadcrumb" itemscope itemtype="https://schema.org/BreadcrumbList">
          <li itemprop="itemListElement" itemscope itemtype="https://schema.org/ListItem">
            <a itemprop="item" href="index.html">
              <span itemprop="name">🏠 Home</span>
            </a>
            <meta itemprop="position" content="1" />
          </li>
          ${pageName !== 'Home' ? `
          <li itemprop="itemListElement" itemscope itemtype="https://schema.org/ListItem">
            <span itemprop="name">${pageName}</span>
            <meta itemprop="position" content="2" />
          </li>` : ''}
        </ol>
      </div>
    `;
    main.insertBefore(breadcrumbs, main.firstChild);

    // Add breadcrumb styles
    if (!document.getElementById('breadcrumb-styles')) {
      const style = document.createElement('style');
      style.id = 'breadcrumb-styles';
      style.textContent = `
        .breadcrumb-nav {
          padding: 1rem 0 0;
          position: relative;
          z-index: 2;
        }
        .breadcrumb {
          list-style: none;
          display: flex;
          flex-wrap: wrap;
          gap: 0.5rem;
          align-items: center;
          font-size: 0.85rem;
          color: var(--c-muted, #9aa7c2);
        }
        .breadcrumb li {
          display: flex;
          align-items: center;
          gap: 0.5rem;
        }
        .breadcrumb li:not(:last-child)::after {
          content: '›';
          color: var(--c-muted, #9aa7c2);
        }
        .breadcrumb a {
          color: var(--c-accent, #ffd400);
          text-decoration: none;
        }
        .breadcrumb a:hover {
          color: var(--c-primary, #ff3b6b);
        }
      `;
      document.head.appendChild(style);
    }
  },

  // Add Local Business structured data
  addLocalBusinessSchema() {
    if (document.getElementById('local-business-schema')) return;
    
    const schema = {
      "@context": "https://schema.org",
      "@type": "SportsActivityLocation",
      "name": "Gen Z Volleyball Malawi",
      "description": "Under-25 volleyball community in Malawi. Training, live streams, registration, leaderboard, and more.",
      "url": "https://michaelkanjodo-hub.github.io/GZVBmalawi/",
      "logo": "https://michaelkanjodo-hub.github.io/GZVBmalawi/favicon.svg",
      "image": "https://michaelkanjodo-hub.github.io/GZVBmalawi/og-image.html",
      "telephone": "0888 58 96 92",
      "email": "volleyballyathu@gmail.com",
      "address": {
        "@type": "PostalAddress",
        "addressLocality": "Lilongwe",
        "addressRegion": "Central Region",
        "addressCountry": "MW"
      },
      "geo": {
        "@type": "GeoCoordinates",
        "latitude": "-13.9626",
        "longitude": "33.7741"
      },
      "openingHoursSpecification": {
        "@type": "OpeningHoursSpecification",
        "dayOfWeek": [
          "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"
        ],
        "opens": "08:00",
        "closes": "20:00"
      },
      "sameAs": [
        "https://facebook.com/genzvolleyballmalawi",
        "https://instagram.com/genzvolleyballmalawi",
        "https://tiktok.com/@genzvolleyballmalawi"
      ],
      "sport": "Volleyball",
      "areaServed": {
        "@type": "Country",
        "name": "Malawi"
      },
      "audience": {
        "@type": "PeopleAudience",
        "suggestedMinAge": 13,
        "suggestedMaxAge": 25
      }
    };

    const script = document.createElement('script');
    script.id = 'local-business-schema';
    script.type = 'application/ld+json';
    script.textContent = JSON.stringify(schema);
    document.head.appendChild(script);
  },

  // Add internal links between pages
  addInternalLinks() {
    const footer = document.querySelector('footer');
    if (!footer) return;

    // Add related pages section before footer
    const related = document.createElement('section');
    related.className = 'related-pages';
    related.innerHTML = `
      <div class="container">
        <h3 style="font-size:1rem; color:var(--c-accent,#ffd400); margin-bottom:1rem;">📌 Explore More</h3>
        <div style="display:flex; flex-wrap:wrap; gap:0.5rem;">
          <a href="index.html" class="btn btn-sm btn-ghost">🏠 Home</a>
          <a href="training.html" class="btn btn-sm btn-ghost">💪 Training</a>
          <a href="live.html" class="btn btn-sm btn-ghost">📡 Live</a>
          <a href="videos.html" class="btn btn-sm btn-ghost">🎬 Videos</a>
          <a href="teams.html" class="btn btn-sm btn-ghost">👥 Teams</a>
          <a href="leaderboard.html" class="btn btn-sm btn-ghost">🏆 Leaderboard</a>
          <a href="matches.html" class="btn btn-sm btn-ghost">📅 Matches</a>
          <a href="register.html" class="btn btn-sm btn-ghost">📝 Register</a>
          <a href="donate.html" class="btn btn-sm btn-ghost">💛 Donate</a>
        </div>
      </div>
    `;
    footer.parentNode.insertBefore(related, footer);
  },

  // Fix missing alt text on images
  fixImageAltText() {
    document.querySelectorAll('img:not([alt])').forEach(img => {
      const src = img.src || '';
      const parent = img.closest('.highlight-card, .video-card, .card');
      const title = parent?.querySelector('h4, h3')?.textContent || '';
      img.alt = title || 'Volleyball image';
    });
  },

  // Remove placeholder texts
  removePlaceholderTexts() {
    const placeholders = [
      'Lorem ipsum',
      'placeholder',
      'coming soon',
      'under construction',
      'TODO',
      'FIXME'
    ];
    
    document.querySelectorAll('p, span, div, h1, h2, h3, h4, h5, h6').forEach(el => {
      const text = el.textContent.trim();
      placeholders.forEach(placeholder => {
        if (text.toLowerCase().includes(placeholder.toLowerCase()) && text.length < 100) {
          // Replace with meaningful content
          if (text.includes('Lorem ipsum')) {
            el.textContent = 'Welcome to Gen Z Volleyball Malawi!';
          }
        }
      });
    });
  },

  // Add skip navigation link
  addSkipNavigation() {
    if (document.querySelector('.skip-link')) return;
    
    const skip = document.createElement('a');
    skip.className = 'skip-link';
    skip.href = '#main';
    skip.textContent = 'Skip to main content';
    document.body.insertBefore(skip, document.body.firstChild);
  },

  // Fix common console errors
  fixConsoleErrors() {
    // Prevent errors from missing elements
    const originalGetElementById = document.getElementById.bind(document);
    document.getElementById = function(id) {
      const el = originalGetElementById(id);
      if (!el) {
        console.debug(`[SEO] Element #${id} not found (non-critical)`);
      }
      return el;
    };
  }
};

// Initialize when DOM is ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => SEO.init());
} else {
  SEO.init();
}

window.SEO = SEO;
