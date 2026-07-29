const supabaseUrl = 'https://ehpgakajxhkhaliejsqy.supabase.co';
const supabaseKey = 'sb_publishable_8FQgJJ4hKkzhbGru64esTA_dYkJCca6';

// Check if Database Sandbox Mode is enabled in localStorage
const isSandboxMode = localStorage.getItem('ssa_sandbox_mode') === 'true';

if (isSandboxMode) {
  // ── Unified Supabase JS Query Builder Emulator ──
  class QueryBuilder {
    constructor(emulator, table) {
      this.emulator = emulator;
      this.table = table;
      this.filters = [];
      this.action = 'select'; // default action
      this.payload = null;
      this.options = null;
      this.limitVal = null;
      this.orderVal = null;
    }

    eq(column, value) {
      this.filters.push(item => item[column] === value);
      return this;
    }

    neq(column, value) {
      this.filters.push(item => item[column] !== value);
      return this;
    }

    ilike(column, value) {
      const exactVal = value.replace(/%/g, '').toLowerCase();
      this.filters.push(item => (item[column] || '').toLowerCase() === exactVal);
      return this;
    }

    limit(n) {
      this.limitVal = n;
      return this;
    }

    order(column, { ascending = true } = {}) {
      this.orderVal = { column, ascending };
      return this;
    }

    select(fields) {
      // select() enables chainable returning of records. Action remains unchanged if already set.
      return this;
    }

    delete() {
      this.action = 'delete';
      return this;
    }

    update(updates) {
      this.action = 'update';
      this.payload = updates;
      return this;
    }

    insert(items) {
      this.action = 'insert';
      this.payload = items;
      return this;
    }

    upsert(items, options) {
      this.action = 'upsert';
      this.payload = items;
      this.options = options;
      return this;
    }

    single() {
      const self = this;
      return {
        async then(resolve, reject) {
          try {
            const res = await self._execute();
            const singleData = Array.isArray(res.data) ? (res.data[0] || null) : (res.data || null);
            resolve({ data: singleData, error: null });
          } catch (e) {
            reject(e);
          }
        }
      };
    }

    async then(resolve, reject) {
      try {
        const res = await this._execute();
        resolve(res);
      } catch (e) {
        reject(e);
      }
    }

    async _execute() {
      const allData = this.emulator._get(this.table);
      let matchedData = [...allData];

      // Apply filters
      for (const filterFn of this.filters) {
        matchedData = matchedData.filter(filterFn);
      }

      let resultData = [];

      switch (this.action) {
        case 'select':
          resultData = matchedData;
          break;

        case 'delete':
          const remainingData = allData.filter(item => !matchedData.some(m => m.id === item.id));
          this.emulator._set(this.table, remainingData);
          resultData = matchedData;
          break;

        case 'update':
          const updates = this.payload || {};
          const updatedAll = allData.map(item => {
            if (matchedData.some(m => m.id === item.id)) {
              const updatedItem = { ...item, ...updates, updated_at: new Date().toISOString() };
              resultData.push(updatedItem);
              return updatedItem;
            }
            return item;
          });
          this.emulator._set(this.table, updatedAll);
          break;

        case 'insert':
          const toInsert = Array.isArray(this.payload) ? this.payload : [this.payload];
          const newItems = toInsert.map(item => ({
            id: item.id || this.emulator._uuid(),
            created_at: item.created_at || new Date().toISOString(),
            ...item
          }));
          const insertedAll = [...allData, ...newItems];
          this.emulator._set(this.table, insertedAll);
          resultData = newItems;
          break;

        case 'upsert':
          const toUpsert = Array.isArray(this.payload) ? this.payload : [this.payload];
          const onConflict = this.options && this.options.onConflict;
          const upsertedAll = [...allData];
          const savedItems = [];

          for (const item of toUpsert) {
            let idx = -1;
            if (onConflict === 'email') {
              idx = upsertedAll.findIndex(x => x.email === item.email);
            } else {
              idx = upsertedAll.findIndex(x => x.id === item.id);
            }

            const processedItem = {
              id: item.id || this.emulator._uuid(),
              created_at: item.created_at || new Date().toISOString(),
              ...item
            };

            if (idx !== -1) {
              upsertedAll[idx] = { ...upsertedAll[idx], ...processedItem };
              savedItems.push(upsertedAll[idx]);
            } else {
              upsertedAll.push(processedItem);
              savedItems.push(processedItem);
            }
          }
          this.emulator._set(this.table, upsertedAll);
          resultData = savedItems;
          break;
      }

      // Apply sorting
      if (this.orderVal) {
        const { column, ascending } = this.orderVal;
        resultData.sort((a, b) => {
          const valA = a[column];
          const valB = b[column];
          if (valA === undefined || valA === null) return 1;
          if (valB === undefined || valB === null) return -1;
          if (valA < valB) return ascending ? -1 : 1;
          if (valA > valB) return ascending ? 1 : -1;
          return 0;
        });
      }

      // Apply limit
      if (this.limitVal !== null) {
        resultData = resultData.slice(0, this.limitVal);
      }

      return { data: resultData, error: null };
    }
  }

  // ── Supabase Client LocalStorage Emulator ──
  class SupabaseEmulator {
    constructor() {
      this.storageKeys = {
        events: 'ssa_events',
        students: 'ssa_students',
        products: 'ssa_products',
        transactions: 'ssa_transactions',
        audit_log: 'ssa_audit_log',
        notifications: 'ssa_notifications',
        users: 'ssa_users'
      };
    }

    _get(table) {
      const key = this.storageKeys[table];
      if (!key) return [];
      try {
        const val = localStorage.getItem(key);
        return val ? JSON.parse(val) : [];
      } catch (e) {
        return [];
      }
    }

    _set(table, data) {
      const key = this.storageKeys[table];
      if (key) {
        localStorage.setItem(key, JSON.stringify(data));
        window.dispatchEvent(new Event('storage'));
      }
    }

    _uuid() {
      return crypto.randomUUID ? crypto.randomUUID() :
        'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
          const r = Math.random() * 16 | 0;
          return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
        });
    }

    channel(ch) {
      return {
        on(event, filter, callback) { return this; },
        subscribe() { return this; }
      };
    }

    from(table) {
      return new QueryBuilder(this, table);
    }
  }

  window.supabaseClient = new SupabaseEmulator();
  console.log('Supabase client mocked with LocalStorage Emulator (Sandbox Mode Active).');
} else {
  // Standard Supabase CDN Initialization
  window.supabaseClient = window.supabase.createClient(supabaseUrl, supabaseKey);
  console.log('Supabase client initialized.');
}
