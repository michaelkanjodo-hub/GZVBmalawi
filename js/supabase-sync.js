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
