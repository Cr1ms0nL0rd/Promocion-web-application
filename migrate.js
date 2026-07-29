const fs = require('fs');
const path = require('path');

const appJsPath = path.join(__dirname, 'app.js');
let content = fs.readFileSync(appJsPath, 'utf8');

const newDbCode = `
// ── Data Layer (Supabase Hybrid) ──
const DB = {
  localCache: {
    events: [], students: [], products: [], transactions: [],
    auditLog: [], notifications: [], users: []
  },
  
  isInitialized: false,

  async init() {
    if (this.isInitialized) return;
    try {
      const [events, students, products, transactions, auditLog, notifications, users] = await Promise.all([
        supabase.from('events').select('*'),
        supabase.from('students').select('*'),
        supabase.from('products').select('*'),
        supabase.from('transactions').select('*'),
        supabase.from('audit_log').select('*'),
        supabase.from('notifications').select('*'),
        supabase.from('users').select('*')
      ]);

      this.localCache.events = events.data || [];
      this.localCache.students = students.data || [];
      this.localCache.products = products.data || [];
      this.localCache.transactions = transactions.data || [];
      this.localCache.auditLog = auditLog.data || [];
      this.localCache.notifications = notifications.data || [];
      this.localCache.users = users.data || [];

      // Setup Realtime
      supabase.channel('public:*')
        .on('postgres_changes', { event: '*', schema: 'public' }, (payload) => {
          this._handleRealtimeChange(payload);
        })
        .subscribe();

      this.isInitialized = true;
    } catch (e) {
      console.error("Supabase init error:", e);
    }
  },

  _handleRealtimeChange(payload) {
    const table = payload.table;
    const cacheKey = table === 'audit_log' ? 'auditLog' : table;
    if (!this.localCache[cacheKey]) return;

    if (payload.eventType === 'INSERT') {
      this.localCache[cacheKey].push(payload.new);
    } else if (payload.eventType === 'UPDATE') {
      const idx = this.localCache[cacheKey].findIndex(item => item.id === payload.new.id);
      if (idx !== -1) this.localCache[cacheKey][idx] = payload.new;
    } else if (payload.eventType === 'DELETE') {
      const idx = this.localCache[cacheKey].findIndex(item => item.id === payload.old.id);
      if (idx !== -1) this.localCache[cacheKey].splice(idx, 1);
    }
    
    // Trigger UI re-render on data change
    if (typeof renderApp === 'function') renderApp();
  },

  // Events
  getEvents() { return [...this.localCache.events].sort((a,b) => b.event_date.localeCompare(a.event_date)); },
  getEvent(id) { return this.localCache.events.find(e => e.id === id); },
  getActiveEvent() { return this.localCache.events.find(e => e.status === 'active'); },
  async saveEvent(data, actor) {
    const isNew = !data.id;
    const ev = isNew 
      ? { ...data, status: 'upcoming', created_by: actor.id }
      : { ...data, updated_at: new Date().toISOString() };
    
    const { data: saved, error } = await supabase.from('events').upsert(ev).select().single();
    if (error) return { error: true, details: error };
    
    if (isNew) {
      await this.writeAudit({ entity_type: 'event', entity_id: saved.id, action: 'create', actor_id: actor.id, actor_role: actor.role, after_state: { event_name: saved.event_name } });
    }
    return { success: true, event: saved };
  },
  async activateEvent(id, actor) {
    const active = this.getActiveEvent();
    if (active) {
      await supabase.from('events').update({ status: 'completed', updated_at: new Date().toISOString() }).eq('id', active.id);
      await this.writeAudit({ entity_type: 'event', entity_id: active.id, action: 'complete', actor_id: actor.id, actor_role: actor.role, before_state: { status: 'active' }, after_state: { status: 'completed' } });
    }
    const { error } = await supabase.from('events').update({ status: 'active', updated_at: new Date().toISOString() }).eq('id', id);
    if (error) return { error: true };
    await this.writeAudit({ entity_type: 'event', entity_id: id, action: 'activate', actor_id: actor.id, actor_role: actor.role, after_state: { status: 'active' } });
    return { success: true };
  },
  async completeEvent(id, actor) {
    const { error } = await supabase.from('events').update({ status: 'completed', updated_at: new Date().toISOString() }).eq('id', id);
    if (error) return { error: true };
    await this.writeAudit({ entity_type: 'event', entity_id: id, action: 'complete', actor_id: actor.id, actor_role: actor.role, after_state: { status: 'completed' } });
    return { success: true };
  },
  async reactivateEvent(id, actor) {
    const { error } = await supabase.from('events').update({ status: 'upcoming', updated_at: new Date().toISOString() }).eq('id', id);
    if (error) return { error: true };
    await this.writeAudit({ entity_type: 'event', entity_id: id, action: 'reactivate', actor_id: actor.id, actor_role: actor.role, before_state: { status: 'completed' }, after_state: { status: 'upcoming' } });
    return { success: true };
  },
  getEventRevenue(eventId) {
    return this.localCache.transactions
      .filter(tx => tx.event_id === eventId && tx.status === 'completed')
      .reduce((s, tx) => s + tx.total_amount, 0);
  },

  // Students
  getStudents(filters = {}) {
    let items = this.localCache.students.filter(s => s.status === 'active');
    if (filters.includeArchived) items = this.localCache.students;
    if (filters.grade) items = items.filter(s => s.grade_level === filters.grade);
    if (filters.program) items = items.filter(s => s.program === filters.program);
    if (filters.q) { const q = filters.q.toLowerCase(); items = items.filter(s => \`\${s.first_name} \${s.last_name}\`.toLowerCase().includes(q)); }
    return items.sort((a, b) => \`\${a.last_name} \${a.first_name}\`.localeCompare(\`\${b.last_name} \${b.first_name}\`));
  },
  getStudent(id) { return this.localCache.students.find(s => s.id === id); },
  async createStudent(data, actor) {
    const studentData = {
      ...data,
      whatsapp_phone: data.whatsapp_phone || '',
      whatsapp_opt_in: data.whatsapp_opt_in || false,
      whatsapp_consent_timestamp: data.whatsapp_opt_in ? new Date().toISOString() : null,
      status: 'active',
      created_by: actor.id,
    };
    const { data: saved, error } = await supabase.from('students').insert(studentData).select().single();
    if (error) throw error;
    
    await this.writeAudit({ entity_type: 'student', entity_id: saved.id, action: 'create', actor_id: actor.id, actor_role: actor.role, after_state: saved });
    if (saved.whatsapp_opt_in) {
      await this.writeAudit({ entity_type: 'student', entity_id: saved.id, action: 'consent_whatsapp', actor_id: actor.id, actor_role: actor.role, after_state: { whatsapp_opt_in: true, whatsapp_phone: saved.whatsapp_phone, consent_timestamp: saved.whatsapp_consent_timestamp } });
    }
    return saved;
  },
  async archiveStudent(id, actor) {
    const txns = this.localCache.transactions.filter(tx => tx.student_id === id && tx.status === 'completed');
    if (txns.length > 0) return { error: true, key: 'errors.studentHasTransactions', count: txns.length };
    
    const before = this.getStudent(id);
    const { error } = await supabase.from('students').update({ status: 'archived', updated_at: new Date().toISOString() }).eq('id', id);
    if (error) return { error: true };
    await this.writeAudit({ entity_type: 'student', entity_id: id, action: 'archive', actor_id: actor.id, actor_role: actor.role, before_state: before });
    return { success: true };
  },

  // Products
  getProducts(filters = {}) {
    let items = this.localCache.products;
    if (filters.status === 'active') items = items.filter(p => p.status === 'active');
    else if (filters.status === 'archived') items = items.filter(p => p.status === 'archived');
    if (filters.q) { const q = filters.q.toLowerCase(); items = items.filter(p => p.item_name.toLowerCase().includes(q)); }
    return items.sort((a, b) => a.item_name.localeCompare(b.item_name));
  },
  getProduct(id) { return this.localCache.products.find(p => p.id === id); },
  async saveProduct(data, actor) {
    const isNew = !data.id;
    const pData = isNew 
      ? { ...data, item_type: data.item_type || 'food', status: 'active', created_by: actor.id }
      : { ...data, updated_at: new Date().toISOString() };

    let before = null;
    if (!isNew) before = this.getProduct(data.id);

    const { data: saved, error } = await supabase.from('products').upsert(pData).select().single();
    if (error) return { error: true };

    if (!isNew && before && before.default_price !== data.default_price) {
      await this.writeAudit({ entity_type: 'product', entity_id: data.id, action: 'price_change', actor_id: actor.id, actor_role: actor.role, before_state: { default_price: before.default_price }, after_state: { default_price: data.default_price } });
    } else if (isNew) {
      await this.writeAudit({ entity_type: 'product', entity_id: saved.id, action: 'create', actor_id: actor.id, actor_role: actor.role, after_state: saved });
    }
    return { success: true, product: saved };
  },
  async archiveProduct(id, actor) {
    const before = this.getProduct(id);
    const { error } = await supabase.from('products').update({ status: 'archived', updated_at: new Date().toISOString() }).eq('id', id);
    if (error) return { error: true };
    await this.writeAudit({ entity_type: 'product', entity_id: id, action: 'archive', actor_id: actor.id, actor_role: actor.role, before_state: before });
    return { success: true };
  },
  async reactivateProduct(id, actor) {
    const { error } = await supabase.from('products').update({ status: 'active', updated_at: new Date().toISOString() }).eq('id', id);
    if (error) return;
    await this.writeAudit({ entity_type: 'product', entity_id: id, action: 'update', actor_id: actor.id, actor_role: actor.role, before_state: { status: 'archived' }, after_state: { status: 'active' } });
  },
  async deleteProduct(id, actor) {
    const before = this.getProduct(id);
    const { error } = await supabase.from('products').delete().eq('id', id);
    if (error) return { error: true };
    await this.writeAudit({ entity_type: 'product', entity_id: id, action: 'delete', actor_id: actor.id, actor_role: actor.role, before_state: before });
    return { success: true };
  },

  // POS Submit
  async submitPOS(payload, actor) {
    const { idempotency_key, event_id, student, line_items } = payload;
    const existing = this.localCache.transactions.find(tx => tx.idempotency_key === idempotency_key);
    if (existing) return { success: true, transaction: existing, duplicate: true };

    const ev = this.getEvent(event_id);
    if (!ev || ev.status !== 'active') return { error: true, key: 'errors.noEvent' };

    let studentRecord;
    if (student.mode === 'new') {
      studentRecord = await this.createStudent({
        first_name: student.first_name, last_name: student.last_name,
        grade_level: student.grade_level, program: student.program,
        whatsapp_phone: student.whatsapp_phone || '',
        whatsapp_opt_in: student.whatsapp_opt_in || false,
      }, actor);
    } else {
      studentRecord = this.getStudent(student.student_id);
      if (!studentRecord || studentRecord.status !== 'active') return { error: true, key: 'errors.noStudent' };
    }

    const resolvedItems = [];
    for (const li of line_items) {
      const prod = this.getProduct(li.product_id);
      if (!prod || prod.status !== 'active') continue;
      const unitPrice = li.unit_price_override != null ? li.unit_price_override : prod.default_price;
      if (li.unit_price_override != null && li.unit_price_override !== prod.default_price) {
        await this.writeAudit({ entity_type: 'transaction', entity_id: idempotency_key, action: 'price_override', actor_id: actor.id, actor_role: actor.role, before_state: { product: prod.item_name, default_price: prod.default_price }, after_state: { product: prod.item_name, override_price: li.unit_price_override } });
      }
      resolvedItems.push({ product_id: prod.id, product_name: prod.item_name, item_type: prod.item_type || 'food', quantity: li.quantity, unit_price: unitPrice, price_override: li.unit_price_override != null && li.unit_price_override !== prod.default_price, line_total: unitPrice * li.quantity });
    }
    if (resolvedItems.length === 0) return { error: true, key: 'errors.noLineItems' };

    const totalAmount = resolvedItems.reduce((s, li) => s + li.line_total, 0);
    const correlation_id = crypto.randomUUID ? crypto.randomUUID() : 'c-id';
    const txn = {
      event_id, student_id: studentRecord.id,
      student_name: \`\${studentRecord.first_name} \${studentRecord.last_name}\`,
      student_grade: studentRecord.grade_level, student_program: studentRecord.program,
      idempotency_key, line_items: resolvedItems, total_amount: totalAmount,
      status: 'completed', created_by: actor.id, created_by_name: actor.name, correlation_id,
    };
    
    const { data: savedTxn, error } = await supabase.from('transactions').insert(txn).select().single();
    if (error) return { error: true, details: error };

    await this.writeAudit({ entity_type: 'transaction', entity_id: savedTxn.id, action: 'create', actor_id: actor.id, actor_role: actor.role, after_state: { total_amount: totalAmount, items: resolvedItems.length, event_id }, correlation_id });

    // WhatsApp Receipt (Consent-Gated)
    let whatsappResult = null;
    if (studentRecord.whatsapp_opt_in && studentRecord.whatsapp_phone) {
      whatsappResult = await this.createNotification({
        transaction_id: savedTxn.id,
        student_id: studentRecord.id,
        student_name: savedTxn.student_name,
        phone_number: studentRecord.whatsapp_phone,
        amount: totalAmount,
        event_name: ev.event_name,
      }, actor);
    }

    return { success: true, transaction: savedTxn, student: studentRecord, whatsappResult };
  },

  async voidTransaction(txnId, reason, actor) {
    const { error } = await supabase.from('transactions').update({ 
      status: 'voided', status_reason: reason, voided_at: new Date().toISOString(), voided_by: actor.id 
    }).eq('id', txnId);
    if (error) return { error: true };
    await this.writeAudit({ entity_type: 'transaction', entity_id: txnId, action: 'void', actor_id: actor.id, actor_role: actor.role, before_state: { status: 'completed' }, after_state: { status: 'voided' }, reason });
    return { success: true };
  },

  // Queries
  getMyTransactionsToday(userId) {
    const today = new Date().toISOString().slice(0, 10);
    return this.localCache.transactions.filter(tx => tx.created_by === userId && tx.created_at.startsWith(today)).sort((a,b) => b.created_at.localeCompare(a.created_at));
  },
  getAllTransactionsToday() {
    const today = new Date().toISOString().slice(0, 10);
    return this.localCache.transactions.filter(tx => tx.created_at.startsWith(today)).sort((a,b) => b.created_at.localeCompare(a.created_at));
  },

  // Reports
  getEventReportData(eventId) {
    const txns = this.localCache.transactions.filter(tx => tx.event_id === eventId && tx.status === 'completed');
    const gradeMap = {};
    for (const tx of txns) {
      const g = tx.student_grade || 'Unknown', p = tx.student_program || 'unknown';
      if (!gradeMap[g]) gradeMap[g] = {};
      if (!gradeMap[g][p]) gradeMap[g][p] = {};
      if (!gradeMap[g][p][tx.student_id]) gradeMap[g][p][tx.student_id] = { student_name: tx.student_name, total_spent: 0, item_count: 0 };
      gradeMap[g][p][tx.student_id].total_spent += tx.total_amount;
      gradeMap[g][p][tx.student_id].item_count += tx.line_items.reduce((s, li) => s + li.quantity, 0);
    }
    const grades = []; let grandTotal = 0;
    for (const g of GRADE_LEVELS) {
      if (!gradeMap[g]) continue;
      const programs = []; let gradeTotal = 0;
      for (const p of ['english', 'spanish']) {
        if (!gradeMap[g]?.[p]) continue;
        const students = Object.values(gradeMap[g][p]).sort((a,b) => a.student_name.localeCompare(b.student_name));
        const programTotal = students.reduce((s, st) => s + st.total_spent, 0);
        gradeTotal += programTotal;
        programs.push({ program: p, program_total: programTotal, students });
      }
      grandTotal += gradeTotal;
      grades.push({ grade_level: g, grade_total: gradeTotal, programs });
    }
    return { grand_total: grandTotal, grades, transaction_count: txns.length };
  },
  getGlobalAnalytics(eventId) {
    let txns = this.localCache.transactions.filter(tx => tx.status === 'completed');
    if (eventId) txns = txns.filter(tx => tx.event_id === eventId);
    const events = this.getEvents();
    const productMap = {};
    let totalItems = 0;
    for (const tx of txns) {
      for (const li of tx.line_items) {
        if (!productMap[li.product_id]) productMap[li.product_id] = { product_name: li.product_name, total_quantity: 0, total_revenue: 0 };
        productMap[li.product_id].total_quantity += li.quantity;
        productMap[li.product_id].total_revenue += li.line_total;
        totalItems += li.quantity;
      }
    }
    const products = Object.values(productMap);
    const totalRevenue = txns.reduce((s, tx) => s + tx.total_amount, 0);
    const bestByRevenue = [...products].sort((a,b) => b.total_revenue - a.total_revenue).slice(0, 5);
    const bestByVolume = [...products].sort((a,b) => b.total_quantity - a.total_quantity).slice(0, 5);
    const worstByRevenue = [...products].sort((a,b) => a.total_revenue - b.total_revenue).slice(0, 5);
    return {
      total_revenue: totalRevenue, total_events: events.length,
      total_students: new Set(txns.map(tx => tx.student_id)).size,
      total_items: totalItems, total_transactions: txns.length,
      best_by_revenue: bestByRevenue, best_by_volume: bestByVolume,
      worst_by_revenue: worstByRevenue, events,
    };
  },
  getStudentPurchaseDirectory(filters = {}) {
    let txns = this.localCache.transactions.filter(tx => tx.status === 'completed');
    if (filters.event_id) txns = txns.filter(tx => tx.event_id === filters.event_id);
    if (filters.grade) txns = txns.filter(tx => tx.student_grade === filters.grade);
    if (filters.program) txns = txns.filter(tx => tx.student_program === filters.program);
    if (filters.q) {
      const q = filters.q.toLowerCase();
      txns = txns.filter(tx => tx.student_name.toLowerCase().includes(q));
    }
    const studentMap = {};
    for (const tx of txns) {
      if (!studentMap[tx.student_id]) {
        const student = this.getStudent(tx.student_id);
        studentMap[tx.student_id] = {
          student_id: tx.student_id,
          last_name: student ? student.last_name : tx.student_name.split(' ').slice(-1)[0],
          first_name: student ? student.first_name : tx.student_name.split(' ').slice(0, -1).join(' '),
          grade_level: tx.student_grade,
          program: tx.student_program,
          items: {},
          total_spent: 0,
        };
      }
      const entry = studentMap[tx.student_id];
      entry.total_spent += tx.total_amount;
      for (const li of tx.line_items) {
        if (!entry.items[li.product_name]) entry.items[li.product_name] = { product_name: li.product_name, quantity: 0, line_total: 0 };
        entry.items[li.product_name].quantity += li.quantity;
        entry.items[li.product_name].line_total += li.line_total;
      }
    }
    const students = Object.values(studentMap).map(s => {
      const itemsList = Object.values(s.items).sort((a, b) => a.product_name.localeCompare(b.product_name));
      return {
        ...s,
        items: itemsList,
        items_summary: itemsList.map(i => \`\${i.product_name} \\u00d7\${i.quantity}\`).join('; '),
      };
    });
    students.sort((a, b) => {
      const ln = a.last_name.localeCompare(b.last_name);
      return ln !== 0 ? ln : a.first_name.localeCompare(b.first_name);
    });
    const total_spent = students.reduce((s, st) => s + st.total_spent, 0);
    return { students, summary: { total_students: students.length, total_spent } };
  },

  // Audit
  async writeAudit(entry) {
    const { error } = await supabase.from('audit_log').insert(entry);
    if (error) console.error("Audit write failed", error);
  },
  getAuditLog(filters = {}, page = 1, perPage = 20) {
    let items = this.localCache.auditLog;
    if (filters.entity_type) items = items.filter(e => e.entity_type === filters.entity_type);
    if (filters.action) items = items.filter(e => e.action === filters.action);
    items.sort((a,b) => b.created_at.localeCompare(a.created_at));
    const total = items.length, totalPages = Math.ceil(total / perPage), start = (page - 1) * perPage;
    return { items: items.slice(start, start + perPage), total, totalPages, page };
  },

  // Notifications
  async createNotification(data, actor) {
    const idempotencyKey = \`wa_receipt_\${data.transaction_id}\`;
    const existing = this.localCache.notifications.find(n => n.idempotency_key === idempotencyKey);
    if (existing) return { success: true, notification: existing, duplicate: true };

    const notification = {
      transaction_id: data.transaction_id, student_id: data.student_id,
      student_name: data.student_name, phone_number: data.phone_number,
      amount: data.amount, event_name: data.event_name,
      idempotency_key: idempotencyKey, status: 'pending'
    };
    
    const { data: saved, error } = await supabase.from('notifications').insert(notification).select().single();
    if (error) return { success: false, error };

    await this.writeAudit({ entity_type: 'notification', entity_id: saved.id, action: 'whatsapp_send', actor_id: actor.id, actor_role: actor.role, after_state: { phone: data.phone_number, transaction_id: data.transaction_id, status: 'pending' } });
    
    // Simulate WhatsApp send
    return new Promise((resolve) => {
      this._simulateWhatsAppSend(saved.id, (result) => {
        resolve({ success: result.success, notification: saved, duplicate: false, error: result.error });
      });
    });
  },
  _simulateWhatsAppSend(notificationId, callback) {
    setTimeout(async () => {
      const n = this.getNotification(notificationId);
      if (!n) { if (callback) callback({ success: false, error: 'Not found' }); return; }
      
      let success = Math.random() > 0.1;
      const phoneNum = n.phone_number || '';
      if (phoneNum.length < 7 || phoneNum.length > 15) success = false;
      
      const status = success ? 'sent' : 'failed';
      const providerMsgId = success ? \`wamid.\${crypto.randomUUID ? crypto.randomUUID().replace(/-/g, '') : 'sim'}\` : '';
      const errMsg = success ? '' : 'Template not approved or phone unreachable';
      
      await this.updateNotificationStatus(notificationId, status, providerMsgId, errMsg);
      
      if (success) {
        setTimeout(async () => {
          await this.updateNotificationStatus(notificationId, 'delivered', providerMsgId, '');
        }, 3000);
      }
      if (callback) callback({ success, provider_message_id: providerMsgId, error: errMsg });
    }, 500);
  },
  getNotification(id) { return this.localCache.notifications.find(n => n.id === id); },
  getNotificationByTxnId(txnId) { return this.localCache.notifications.find(n => n.transaction_id === txnId); },
  async updateNotificationStatus(id, status, providerMsgId, errorMsg) {
    const update = { status, updated_at: new Date().toISOString() };
    if (providerMsgId) update.provider_message_id = providerMsgId;
    if (errorMsg) update.error_message = errorMsg;
    await supabase.from('notifications').update(update).eq('id', id);
    return { success: true };
  },
  getNotifications(filters = {}, page = 1, perPage = 20) {
    let items = this.localCache.notifications;
    if (filters.status) items = items.filter(n => n.status === filters.status);
    items.sort((a,b) => b.created_at.localeCompare(a.created_at));
    const total = items.length, totalPages = Math.ceil(total / perPage), start = (page - 1) * perPage;
    return { items: items.slice(start, start + perPage), total, totalPages, page };
  },
  getNotificationStats() {
    const all = this.localCache.notifications;
    return {
      total: all.length,
      sent: all.filter(n => n.status === 'sent').length,
      delivered: all.filter(n => n.status === 'delivered').length,
      read: all.filter(n => n.status === 'read').length,
      failed: all.filter(n => n.status === 'failed').length,
      pending: all.filter(n => n.status === 'pending').length,
    };
  },

  // Seed Data (via Supabase)
  async initSeedData() {
    // Check if seeded based on Supabase events table
    const { data: existingEvents } = await supabase.from('events').select('id').limit(1);
    if (existingEvents && existingEvents.length > 0) return;

    // Users
    const users = SEED_USERS.map(u => ({ email: u.email, role: u.role, password_hash: u.password_hash, is_seed: true }));
    await supabase.from('users').upsert(users, { onConflict: 'email' });
    // Products
    const products = SEED_PRODUCTS.map(p => ({ item_name: p.item_name, default_price: p.default_price, item_type: p.item_type || 'food', is_seed: true }));
    await supabase.from('products').insert(products);
    // Students
    const students = SEED_STUDENTS.map(s => ({ first_name: s.first_name, last_name: s.last_name, grade_level: s.grade_level, program: s.program, is_seed: true }));
    await supabase.from('students').insert(students);
    // Events
    const events = SEED_EVENTS.map(e => ({ event_name: e.event_name, event_date: e.event_date, status: e.status, is_seed: true }));
    await supabase.from('events').insert(events);
    
    // Refresh cache
    this.isInitialized = false;
    await this.init();
  },
  async clearSeedData() {
    const actor = getCurrentUser(); let count = 0;
    const { data: pData } = await supabase.from('products').update({ status: 'archived' }).eq('is_seed', true).eq('status', 'active').select();
    const { data: sData } = await supabase.from('students').update({ status: 'archived' }).eq('is_seed', true).eq('status', 'active').select();
    count = (pData?.length || 0) + (sData?.length || 0);
    await this.writeAudit({ entity_type: 'system', entity_id: 'seed_data', action: 'archive', actor_id: actor.id, actor_role: actor.role, after_state: { archived: count } });
    return { count };
  },
  async hardReset() {
    // Warning: RLS allows DELETE, but this clears everything!
    await Promise.all([
      supabase.from('notifications').delete().neq('id', '00000000-0000-0000-0000-000000000000'),
      supabase.from('audit_log').delete().neq('id', '00000000-0000-0000-0000-000000000000'),
      supabase.from('transaction_line_items').delete().neq('id', '00000000-0000-0000-0000-000000000000')
    ]);
    await supabase.from('transactions').delete().neq('id', '00000000-0000-0000-0000-000000000000');
    await Promise.all([
      supabase.from('events').delete().neq('id', '00000000-0000-0000-0000-000000000000'),
      supabase.from('products').delete().neq('id', '00000000-0000-0000-0000-000000000000'),
      supabase.from('students').delete().neq('id', '00000000-0000-0000-0000-000000000000'),
      supabase.from('users').delete().neq('id', '00000000-0000-0000-0000-000000000000')
    ]);
    this.isInitialized = false;
    await this.initSeedData();
  },
  hasSeedData() {
    return this.localCache.products.some(p => p.is_seed && p.status === 'active') ||
           this.localCache.students.some(s => s.is_seed && s.status === 'active');
  },

  // Checklists
  getActivityChecklistData(filters = {}) {
    let txns = this.localCache.transactions.filter(tx => tx.status === 'completed');
    if (filters.event_id) txns = txns.filter(tx => tx.event_id === filters.event_id);
    if (filters.grade) txns = txns.filter(tx => tx.student_grade === filters.grade);
    if (filters.program) txns = txns.filter(tx => tx.student_program === filters.program);
    if (filters.q) {
      const q = filters.q.toLowerCase();
      txns = txns.filter(tx => tx.student_name.toLowerCase().includes(q));
    }
    const studentMap = {};
    for (const tx of txns) {
      const activityItems = tx.line_items.filter(li => (li.item_type || 'food') === 'activity');
      if (activityItems.length === 0) continue;
      if (!studentMap[tx.student_id]) {
        const student = this.getStudent(tx.student_id);
        studentMap[tx.student_id] = {
          student_name: student ? \`\${student.last_name}, \${student.first_name}\` : tx.student_name,
          grade_level: tx.student_grade,
          student_program: tx.student_program,
          activities: [],
        };
      }
      for (const li of activityItems) {
        for (let i = 0; i < li.quantity; i++) {
          studentMap[tx.student_id].activities.push(li.product_name);
        }
      }
    }
    const students = Object.values(studentMap).sort((a, b) => a.student_name.localeCompare(b.student_name));
    return { students, total: students.length };
  },
  getFoodChecklistData(filters = {}) {
    let txns = this.localCache.transactions.filter(tx => tx.status === 'completed');
    if (filters.event_id) txns = txns.filter(tx => tx.event_id === filters.event_id);
    if (filters.grade) txns = txns.filter(tx => tx.student_grade === filters.grade);
    if (filters.program) txns = txns.filter(tx => tx.student_program === filters.program);
    if (filters.q) {
      const q = filters.q.toLowerCase();
      txns = txns.filter(tx => tx.student_name.toLowerCase().includes(q));
    }
    const studentMap = {};
    for (const tx of txns) {
      const foodItems = tx.line_items.filter(li => (li.item_type || 'food') === 'food');
      if (foodItems.length === 0) continue;
      if (!studentMap[tx.student_id]) {
        const student = this.getStudent(tx.student_id);
        studentMap[tx.student_id] = {
          student_name: student ? \`\${student.last_name}, \${student.first_name}\` : tx.student_name,
          grade_level: tx.student_grade,
          student_program: tx.student_program,
          food_items: {},
        };
      }
      const entry = studentMap[tx.student_id];
      for (const li of foodItems) {
        if (!entry.food_items[li.product_name]) {
          entry.food_items[li.product_name] = 0;
        }
        entry.food_items[li.product_name] += li.quantity;
      }
    }
    const students = Object.values(studentMap).map(s => {
      const itemsArr = Object.entries(s.food_items)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([name, qty]) => ({ product_name: name, quantity: qty }));
      return {
        ...s,
        food_items_list: itemsArr,
        food_summary: itemsArr.map(i => \`\${i.product_name} (x\${i.quantity})\`).join(', '),
      };
    });
    students.sort((a, b) => a.student_name.localeCompare(b.student_name));
    return { students, total: students.length };
  },
  getFoodTicketData(eventId) {
    if (!eventId) return { tickets: [], event_name: '', total: 0 };
    const ev = this.getEvent(eventId);
    if (!ev) return { tickets: [], event_name: '', total: 0 };
    const txns = this.localCache.transactions.filter(tx => tx.event_id === eventId && tx.status === 'completed');
    const tickets = [];
    let ticketNum = 1;
    for (const tx of txns) {
      for (const li of tx.line_items) {
        if ((li.item_type || 'food') !== 'food') continue;
        for (let i = 0; i < li.quantity; i++) {
          tickets.push({
            ticket_id: \`T-\${String(ticketNum).padStart(4, '0')}\`,
            student_name: tx.student_name,
            student_grade: tx.student_grade,
            student_program: tx.student_program,
            item_name: li.product_name,
            event_name: ev.event_name,
          });
          ticketNum++;
        }
      }
    }
    return { tickets, event_name: ev.event_name, total: tickets.length };
  }
};
`;

let newContent = content.slice(0, content.indexOf('const DB = {')) + newDbCode + content.slice(content.indexOf('// ── Auth ──'));

// Now apply regex replacements for UI async writes
const replacements = [
  // getUsers() and getCurrentUser() adjustments since users is in cache now
  { from: /function getUsers\(\) \{[\s\S]*?return \[\]; \} \}/, to: 'function getUsers() { return DB.localCache.users || []; }' },
  // handleLogin
  { from: 'async function handleLogin(e) {', to: 'async function handleLogin(e) {\n  await DB.init();' },
  // executeVoid
  { from: 'function executeVoid(txnId) {', to: 'async function executeVoid(txnId) {' },
  { from: 'const res = DB.voidTransaction(txnId, reason, getCurrentUser());', to: 'const res = await DB.voidTransaction(txnId, reason, getCurrentUser());' },
  // saveProduct
  { from: 'function saveProduct(id) {', to: 'async function saveProduct(id) {' },
  { from: 'const res = DB.saveProduct(data, getCurrentUser());', to: 'const res = await DB.saveProduct(data, getCurrentUser());' },
  // archiveProduct
  { from: 'function archiveProduct(id, name) {', to: 'async function archiveProduct(id, name) {' },
  { from: 'const res = DB.archiveProduct(id, getCurrentUser());', to: 'const res = await DB.archiveProduct(id, getCurrentUser());' },
  // reactivateProduct
  { from: 'function reactivateProduct(id) {', to: 'async function reactivateProduct(id) {' },
  { from: 'DB.reactivateProduct(id, getCurrentUser());', to: 'await DB.reactivateProduct(id, getCurrentUser());' },
  // deleteProduct
  { from: 'function deleteProduct(id, name) {', to: 'async function deleteProduct(id, name) {' },
  { from: 'const res = DB.deleteProduct(id, getCurrentUser());', to: 'const res = await DB.deleteProduct(id, getCurrentUser());' },
  // saveEvent
  { from: 'function saveEvent(id) {', to: 'async function saveEvent(id) {' },
  { from: 'const res = DB.saveEvent(data, getCurrentUser());', to: 'const res = await DB.saveEvent(data, getCurrentUser());' },
  // activateEvent
  { from: 'function activateEvent(id) {', to: 'async function activateEvent(id) {' },
  { from: 'const res = DB.activateEvent(id, getCurrentUser());', to: 'const res = await DB.activateEvent(id, getCurrentUser());' },
  // completeEvent
  { from: 'function completeEvent(id) {', to: 'async function completeEvent(id) {' },
  { from: 'const res = DB.completeEvent(id, getCurrentUser());', to: 'const res = await DB.completeEvent(id, getCurrentUser());' },
  // reactivateEvent
  { from: 'function reactivateEvent(id) {', to: 'async function reactivateEvent(id) {' },
  { from: 'const res = DB.reactivateEvent(id, getCurrentUser());', to: 'const res = await DB.reactivateEvent(id, getCurrentUser());' },
  // clearSeedData
  { from: 'function clearSeedData() {', to: 'async function clearSeedData() {' },
  { from: 'const res = DB.clearSeedData();', to: 'const res = await DB.clearSeedData();' },
  // hardResetDatabase
  { from: 'function hardResetDatabase() {', to: 'async function hardResetDatabase() {' },
  { from: 'DB.hardReset();', to: 'await DB.hardReset();' },
  // DOMContentLoaded
  { from: 'DB.initSeedData();\n  renderApp();', to: 'DB.init().then(() => {\n    DB.initSeedData().then(() => renderApp());\n  });' },
  { from: 'DB.initSeedData();\nrenderApp();', to: 'DB.init().then(() => {\n    DB.initSeedData().then(() => renderApp());\n});' }
];

for (const rep of replacements) {
  newContent = newContent.replace(rep.from, rep.to);
}

fs.writeFileSync(appJsPath, newContent, 'utf8');
console.log('Migration complete.');
