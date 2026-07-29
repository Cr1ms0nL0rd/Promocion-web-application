-- ============================================================
-- School Sales App — Supabase Schema Setup
-- Run this in the Supabase SQL Editor (Dashboard → SQL Editor → New query)
-- ============================================================

-- 1. Users (staff & admin accounts)
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT UNIQUE NOT NULL,
  role TEXT NOT NULL DEFAULT 'staff' CHECK (role IN ('admin', 'staff')),
  password_hash TEXT NOT NULL,
  is_seed BOOLEAN DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- 2. Events (sales events)
CREATE TABLE IF NOT EXISTS events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_name TEXT NOT NULL,
  event_date DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'upcoming' CHECK (status IN ('upcoming', 'active', 'completed')),
  is_seed BOOLEAN DEFAULT false,
  created_by TEXT,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- 3. Students
CREATE TABLE IF NOT EXISTS students (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  grade_level TEXT NOT NULL,
  program TEXT NOT NULL CHECK (program IN ('english', 'spanish')),
  whatsapp_phone TEXT DEFAULT '',
  whatsapp_opt_in BOOLEAN DEFAULT false,
  whatsapp_consent_timestamp TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  is_seed BOOLEAN DEFAULT false,
  created_by TEXT,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now(),
  teacher_role TEXT DEFAULT NULL,
  is_vip BOOLEAN DEFAULT false
);

-- 4. Products
CREATE TABLE IF NOT EXISTS products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  item_name TEXT NOT NULL,
  default_price INTEGER NOT NULL,
  item_type TEXT NOT NULL DEFAULT 'food' CHECK (item_type IN ('food', 'activity', 'merchandise')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  is_seed BOOLEAN DEFAULT false,
  sales_limit INTEGER DEFAULT NULL,
  customer_limit INTEGER DEFAULT NULL,
  class_limit INTEGER DEFAULT NULL,
  created_by TEXT,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);


-- 5. Transactions (line_items stored as JSONB for simplicity)
CREATE TABLE IF NOT EXISTS transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID REFERENCES events(id),
  student_id UUID REFERENCES students(id),
  student_name TEXT NOT NULL,
  student_grade TEXT,
  student_program TEXT,
  idempotency_key TEXT UNIQUE NOT NULL,
  line_items JSONB NOT NULL DEFAULT '[]',
  total_amount INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('completed', 'voided')),
  status_reason TEXT,
  correlation_id UUID,
  created_by TEXT,
  created_by_name TEXT,
  voided_at TIMESTAMPTZ,
  voided_by TEXT,
  created_at TIMESTAMPTZ DEFAULT now(),
  edited_at TIMESTAMPTZ DEFAULT NULL,
  tickets_given BOOLEAN DEFAULT false
);

-- 6. Audit Log
CREATE TABLE IF NOT EXISTS audit_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  action TEXT NOT NULL,
  actor_id TEXT,
  actor_role TEXT,
  before_state JSONB,
  after_state JSONB,
  reason TEXT,
  correlation_id UUID,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- 7. Notifications (WhatsApp receipts)
CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_id UUID REFERENCES transactions(id),
  student_id UUID REFERENCES students(id),
  student_name TEXT,
  phone_number TEXT,
  amount INTEGER,
  event_name TEXT,
  provider_message_id TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  error_message TEXT DEFAULT '',
  idempotency_key TEXT UNIQUE,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- ============================================================
-- Row Level Security (permissive — all operations allowed)
-- ============================================================

ALTER TABLE users ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Allow all on users" ON users FOR ALL USING (true) WITH CHECK (true);

ALTER TABLE events ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Allow all on events" ON events FOR ALL USING (true) WITH CHECK (true);

ALTER TABLE students ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Allow all on students" ON students FOR ALL USING (true) WITH CHECK (true);

ALTER TABLE products ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Allow all on products" ON products FOR ALL USING (true) WITH CHECK (true);

ALTER TABLE transactions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Allow all on transactions" ON transactions FOR ALL USING (true) WITH CHECK (true);

ALTER TABLE audit_log ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Allow all on audit_log" ON audit_log FOR ALL USING (true) WITH CHECK (true);

ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Allow all on notifications" ON notifications FOR ALL USING (true) WITH CHECK (true);

-- ============================================================
-- Enable Realtime for all tables
-- ============================================================

ALTER PUBLICATION supabase_realtime ADD TABLE events;
ALTER PUBLICATION supabase_realtime ADD TABLE students;
ALTER PUBLICATION supabase_realtime ADD TABLE products;
ALTER PUBLICATION supabase_realtime ADD TABLE transactions;
ALTER PUBLICATION supabase_realtime ADD TABLE notifications;

-- ============================================================
-- Indexes for common queries
-- ============================================================

CREATE INDEX IF NOT EXISTS idx_transactions_event_id ON transactions(event_id);
CREATE INDEX IF NOT EXISTS idx_transactions_student_id ON transactions(student_id);
CREATE INDEX IF NOT EXISTS idx_transactions_created_at ON transactions(created_at);
CREATE INDEX IF NOT EXISTS idx_transactions_idempotency ON transactions(idempotency_key);
CREATE INDEX IF NOT EXISTS idx_students_status ON students(status);
CREATE INDEX IF NOT EXISTS idx_products_status ON products(status);
CREATE INDEX IF NOT EXISTS idx_audit_log_created_at ON audit_log(created_at);
CREATE INDEX IF NOT EXISTS idx_notifications_transaction_id ON notifications(transaction_id);

-- ============================================================
-- Schema Migrations (Apply this to existing database setups)
-- ============================================================

-- Migration: Add sales_limit to products table
ALTER TABLE products ADD COLUMN IF NOT EXISTS sales_limit INTEGER DEFAULT NULL;

-- Migration: Add customer_limit to products table
ALTER TABLE products ADD COLUMN IF NOT EXISTS customer_limit INTEGER DEFAULT NULL;

-- Migration: Add teacher_role to students table
ALTER TABLE students ADD COLUMN IF NOT EXISTS teacher_role TEXT DEFAULT NULL;

-- Migration: Add is_vip to students table
ALTER TABLE students ADD COLUMN IF NOT EXISTS is_vip BOOLEAN DEFAULT false;

-- Migration: Add edited_at to transactions table
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS edited_at TIMESTAMPTZ DEFAULT NULL;

-- Migration: Enforce VIP limit at database level to prevent race conditions
CREATE OR REPLACE FUNCTION check_vip_limit()
RETURNS TRIGGER AS $$
DECLARE
  vip_count INTEGER;
BEGIN
  IF NEW.is_vip = true AND NEW.status = 'active' THEN
    SELECT COUNT(*) INTO vip_count
    FROM students
    WHERE grade_level = NEW.grade_level
      AND program = NEW.program
      AND status = 'active'
      AND is_vip = true
      AND id <> NEW.id;
      
    IF vip_count >= 3 THEN
      RAISE EXCEPTION 'VIP limit exceeded: Max 3 VIPs allowed per grade and program.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS enforce_vip_limit ON students;
CREATE TRIGGER enforce_vip_limit
BEFORE INSERT OR UPDATE ON students
FOR EACH ROW
EXECUTE FUNCTION check_vip_limit();

-- Migration: Add class_limit to products table
ALTER TABLE products ADD COLUMN IF NOT EXISTS class_limit INTEGER DEFAULT NULL;

-- Migration: Add tickets_given to transactions table
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS tickets_given BOOLEAN DEFAULT false;
