// ============================================================
// Seed Data v2 — Event-Based Architecture
// 20 User Accounts + Sample Events, Products, Students
// ============================================================

const DEFAULT_HASH = "1c65fbadbabc1c6800343414d2e46867e37704a5a25bb3a8b83bc495cda253b7"; // SHA-256 for "Genesis2026!"

const SEED_USERS = [
  // 2 Admins
  { email: "admin1@genesis.edu.do", role: "admin", password_hash: DEFAULT_HASH },
  { email: "admin2@genesis.edu.do", role: "admin", password_hash: DEFAULT_HASH },
  // 18 Staff
  { email: "staff1@genesis.edu.do", role: "staff", password_hash: DEFAULT_HASH },
  { email: "staff2@genesis.edu.do", role: "staff", password_hash: DEFAULT_HASH },
  { email: "staff3@genesis.edu.do", role: "staff", password_hash: DEFAULT_HASH },
  { email: "staff4@genesis.edu.do", role: "staff", password_hash: DEFAULT_HASH },
  { email: "staff5@genesis.edu.do", role: "staff", password_hash: DEFAULT_HASH },
  { email: "staff6@genesis.edu.do", role: "staff", password_hash: DEFAULT_HASH },
  { email: "staff7@genesis.edu.do", role: "staff", password_hash: DEFAULT_HASH },
  { email: "staff8@genesis.edu.do", role: "staff", password_hash: DEFAULT_HASH },
  { email: "staff9@genesis.edu.do", role: "staff", password_hash: DEFAULT_HASH },
  { email: "staff10@genesis.edu.do", role: "staff", password_hash: DEFAULT_HASH },
  { email: "staff11@genesis.edu.do", role: "staff", password_hash: DEFAULT_HASH },
  { email: "staff12@genesis.edu.do", role: "staff", password_hash: DEFAULT_HASH },
  { email: "staff13@genesis.edu.do", role: "staff", password_hash: DEFAULT_HASH },
  { email: "staff14@genesis.edu.do", role: "staff", password_hash: DEFAULT_HASH },
  { email: "staff15@genesis.edu.do", role: "staff", password_hash: DEFAULT_HASH },
  { email: "staff16@genesis.edu.do", role: "staff", password_hash: DEFAULT_HASH },
  { email: "staff17@genesis.edu.do", role: "staff", password_hash: DEFAULT_HASH },
  { email: "staff18@genesis.edu.do", role: "staff", password_hash: DEFAULT_HASH },
];

const SEED_PRODUCTS = [
  { item_name: "Playera Chica", default_price: 12000, item_type: "food", is_seed: true },
  { item_name: "Playera Mediana", default_price: 15000, item_type: "food", is_seed: true },
  { item_name: "Playera Grande", default_price: 18000, item_type: "food", is_seed: true },
  { item_name: "Anuario", default_price: 25000, item_type: "food", is_seed: true },
  { item_name: "Gorra", default_price: 8000, item_type: "food", is_seed: true },
  { item_name: "Sudadera", default_price: 35000, item_type: "food", is_seed: true },
  { item_name: "Hot Dog", default_price: 5000, item_type: "food", is_seed: true },
  { item_name: "Refresco", default_price: 3000, item_type: "food", is_seed: true },
  { item_name: "Pista de Obstáculos", default_price: 10000, item_type: "activity", is_seed: true },
];

const SEED_STUDENTS = [
  { first_name: "Juan", last_name: "Pérez", grade_level: "K", program: "spanish", is_seed: true },
  { first_name: "María", last_name: "García", grade_level: "3", program: "spanish", is_seed: true },
  { first_name: "John", last_name: "Smith", grade_level: "5", program: "english", is_seed: true },
  { first_name: "Emily", last_name: "Davis", grade_level: "8", program: "english", is_seed: true },
  { first_name: "Ana", last_name: "López", grade_level: "10", program: "spanish", is_seed: true },
  { first_name: "Carlos", last_name: "Mendoza", grade_level: "12", program: "english", is_seed: true },
  { first_name: "Mateo", last_name: "Díaz", grade_level: "K4", program: "spanish", is_seed: true },
  { first_name: "Sofia", last_name: "Taylor", grade_level: "K5", program: "english", is_seed: true },
];

const SEED_EVENTS = [
  { event_name: "Venta de Uniformes Otoño 2026", event_date: "2026-09-15", status: "upcoming", is_seed: true },
  { event_name: "Feria del Libro Primavera 2026", event_date: "2026-03-20", status: "completed", is_seed: true },
];

const GRADE_LEVELS = ["Párvulo", "Pre-Kinder", "Kinder", "Pre-Primario", "K4", "K5", "Teachers", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"];
