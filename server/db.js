const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const fs = require('fs');
const bcrypt = require('bcryptjs');

// Store db in AppData (Windows/Electron) or /tmp (Linux/Render)
let dbDir, dbPath;
if (process.env.NODE_ENV === 'production' || process.platform === 'linux') {
    // Render.com or Linux server - use /tmp
    dbDir = '/tmp/RestroMatePOS';
    if (!fs.existsSync(dbDir)) fs.mkdirSync(dbDir, { recursive: true });
    dbPath = path.join(dbDir, 'database.sqlite');
} else {
    // Windows Electron app
    const appDataPath = process.env.APPDATA || path.join(process.env.HOME, 'AppData', 'Roaming');
    dbDir = path.join(appDataPath, 'RestroMatePOS');
    if (!fs.existsSync(dbDir)) fs.mkdirSync(dbDir, { recursive: true });
    dbPath = path.join(dbDir, 'database.sqlite');
}
const db = new sqlite3.Database(dbPath, (err) => {
    if (err) {
        console.error('Error opening database', err.message);
    } else {
        console.log(`[DB] Connected to SQLite database at ${dbPath}`);
        initDB();
    }
});

function initDB() {
    db.serialize(() => {
        db.run("PRAGMA foreign_keys = ON;");
        // --- NEW MULTI-TENANT TABLES ---

        // Super Admins
        db.run(`CREATE TABLE IF NOT EXISTS super_admins (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT UNIQUE,
            password TEXT
        )`);

        // Insert default super admin if not exists
        db.get(`SELECT * FROM super_admins WHERE username = 'superadmin'`, async (err, row) => {
            if (!row) {
                const hash = await bcrypt.hash('superadmin123', 10);
                db.run(`INSERT INTO super_admins (username, password) VALUES (?, ?)`, ['superadmin', hash]);
            }
        });

        // Shops
        db.run(`CREATE TABLE IF NOT EXISTS shops (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT,
            email TEXT,
            phone TEXT,
            address TEXT,
            status TEXT DEFAULT 'active',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )`);

        // Plans
        db.run(`CREATE TABLE IF NOT EXISTS plans (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT UNIQUE,
            price REAL,
            duration_days INTEGER
        )`);

        // Insert default plans
        db.get(`SELECT * FROM plans WHERE name = 'Free Trial'`, (err, row) => {
            if (!row) {
                db.run(`INSERT INTO plans (name, price, duration_days) VALUES ('Free Trial', 0, 14)`);
                db.run(`INSERT INTO plans (name, price, duration_days) VALUES ('Basic', 10, 30)`);
                db.run(`INSERT INTO plans (name, price, duration_days) VALUES ('Premium', 25, 30)`);
            }
        });

        // Shop Plans (Subscriptions)
        db.run(`CREATE TABLE IF NOT EXISTS shop_plans (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            shop_id INTEGER,
            plan_id INTEGER,
            start_date DATETIME,
            expiry_date DATETIME,
            status TEXT DEFAULT 'active',
            FOREIGN KEY (shop_id) REFERENCES shops(id) ON DELETE CASCADE,
            FOREIGN KEY (plan_id) REFERENCES plans(id)
        )`);

        // --- EXISTING TABLES & ALTERATIONS ---

        // Users Table
        db.run(`CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            shop_id INTEGER,
            username TEXT UNIQUE,
            password TEXT,
            role TEXT DEFAULT 'admin',
            FOREIGN KEY (shop_id) REFERENCES shops(id) ON DELETE CASCADE
        )`);
        db.run(`ALTER TABLE users ADD COLUMN shop_id INTEGER`, (err) => {});
        db.run(`ALTER TABLE users ADD COLUMN role TEXT DEFAULT 'admin'`, (err) => {});

        // Settings Table
        db.run(`CREATE TABLE IF NOT EXISTS settings (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            shop_id INTEGER,
            restaurant_name TEXT,
            address TEXT,
            phone TEXT,
            currency TEXT,
            logo_path TEXT,
            receipt_size TEXT DEFAULT '80mm',
            auto_print INTEGER DEFAULT 0,
            bill_prefix TEXT DEFAULT 'RM',
            FOREIGN KEY (shop_id) REFERENCES shops(id) ON DELETE CASCADE
        )`);
        db.run(`ALTER TABLE settings ADD COLUMN shop_id INTEGER`, (err) => {});
        // ... (other settings alter calls will be handled in a migration if needed, but existing ones are fine for structure)

        // Categories Table
        db.run(`CREATE TABLE IF NOT EXISTS categories (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            shop_id INTEGER,
            name TEXT,
            FOREIGN KEY (shop_id) REFERENCES shops(id) ON DELETE CASCADE
        )`);
        db.run(`ALTER TABLE categories ADD COLUMN shop_id INTEGER`, (err) => {});

        // Food Items Table
        db.run(`CREATE TABLE IF NOT EXISTS food_items (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            shop_id INTEGER,
            category_id INTEGER,
            name TEXT,
            image TEXT,
            cost_price REAL,
            selling_price REAL,
            stock INTEGER DEFAULT 0,
            FOREIGN KEY (shop_id) REFERENCES shops(id) ON DELETE CASCADE,
            FOREIGN KEY (category_id) REFERENCES categories (id) ON DELETE SET NULL
        )`);
        db.run(`ALTER TABLE food_items ADD COLUMN shop_id INTEGER`, (err) => {});

        // Tables Management
        db.run(`CREATE TABLE IF NOT EXISTS restaurant_tables (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            shop_id INTEGER,
            name TEXT,
            status TEXT DEFAULT 'Available',
            FOREIGN KEY (shop_id) REFERENCES shops(id) ON DELETE CASCADE
        )`);
        db.run(`ALTER TABLE restaurant_tables ADD COLUMN shop_id INTEGER`, (err) => {});

        // Orders Table
        db.run(`CREATE TABLE IF NOT EXISTS orders (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            shop_id INTEGER,
            bill_number TEXT,
            table_id INTEGER,
            subtotal REAL,
            discount REAL DEFAULT 0,
            total_amount REAL,
            payment_method TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (shop_id) REFERENCES shops(id) ON DELETE CASCADE
        )`);
        db.run(`ALTER TABLE orders ADD COLUMN shop_id INTEGER`, (err) => {});
        db.run(`ALTER TABLE orders ADD COLUMN bill_number TEXT`, (err) => {}); // Ensure this runs too

        // Order Items Table
        db.run(`CREATE TABLE IF NOT EXISTS order_items (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            shop_id INTEGER,
            order_id INTEGER,
            food_item_id INTEGER,
            quantity INTEGER,
            price REAL,
            FOREIGN KEY (shop_id) REFERENCES shops(id) ON DELETE CASCADE,
            FOREIGN KEY (order_id) REFERENCES orders (id) ON DELETE CASCADE,
            FOREIGN KEY (food_item_id) REFERENCES food_items (id)
        )`);
        db.run(`ALTER TABLE order_items ADD COLUMN shop_id INTEGER`, (err) => {});

        // Sales Table
        db.run(`CREATE TABLE IF NOT EXISTS sales (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            shop_id INTEGER,
            order_id INTEGER,
            total_amount REAL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (shop_id) REFERENCES shops(id) ON DELETE CASCADE,
            FOREIGN KEY (order_id) REFERENCES orders (id)
        )`);
        db.run(`ALTER TABLE sales ADD COLUMN shop_id INTEGER`, (err) => {});

        // --- DATA MIGRATION: Assign orphan rows to Default Shop ---
        db.get(`SELECT * FROM shops WHERE id = 1`, async (err, shop) => {
            if (!shop) {
                // Create default shop
                db.run(`INSERT INTO shops (id, name, email, phone) VALUES (1, 'Default Branch', 'admin@example.com', '000000000')`);
                
                // Create default trial plan for default shop (14 days from now)
                const expiry = new Date();
                expiry.setDate(expiry.getDate() + 14);
                db.run(`INSERT INTO shop_plans (shop_id, plan_id, start_date, expiry_date) VALUES (1, 1, ?, ?)`, [new Date().toISOString(), expiry.toISOString()]);

                // Move existing 'admin' user to shop 1
                db.get(`SELECT * FROM users WHERE username = 'admin'`, async (err, user) => {
                    if (!user) {
                        const hash = await bcrypt.hash('admin123', 10);
                        db.run(`INSERT INTO users (shop_id, username, password, role) VALUES (1, 'admin', ?, 'admin')`, [hash]);
                    } else {
                        db.run(`UPDATE users SET shop_id = 1, role = 'admin' WHERE username = 'admin'`);
                    }
                });

                // Move settings id=1 to shop 1
                db.get(`SELECT * FROM settings WHERE id = 1`, (err, setting) => {
                    if (!setting) {
                        db.run(`INSERT INTO settings (id, shop_id, restaurant_name, currency, bill_prefix) VALUES (1, 1, 'RestroMate Default', 'LKR', 'RM')`);
                    } else {
                        db.run(`UPDATE settings SET shop_id = 1 WHERE id = 1`);
                    }
                });
            }

            // Blanket run: Update any row with NULL shop_id to 1 (migration for old data)
            db.run(`UPDATE users SET shop_id = 1 WHERE shop_id IS NULL`);
            db.run(`UPDATE settings SET shop_id = 1 WHERE shop_id IS NULL`);
            db.run(`UPDATE categories SET shop_id = 1 WHERE shop_id IS NULL`);
            db.run(`UPDATE food_items SET shop_id = 1 WHERE shop_id IS NULL`);
            db.run(`UPDATE restaurant_tables SET shop_id = 1 WHERE shop_id IS NULL`);
            db.run(`UPDATE orders SET shop_id = 1 WHERE shop_id IS NULL`);
            db.run(`UPDATE order_items SET shop_id = 1 WHERE shop_id IS NULL`);
            db.run(`UPDATE sales SET shop_id = 1 WHERE shop_id IS NULL`);
        });

    });
}

// Utility wrapper for promises
const dbOps = {
    all: (query, params = []) => new Promise((resolve, reject) => db.all(query, params, (err, rows) => err ? reject(err) : resolve(rows))),
    get: (query, params = []) => new Promise((resolve, reject) => db.get(query, params, (err, row) => err ? reject(err) : resolve(row))),
    run: (query, params = []) => new Promise((resolve, reject) => db.run(query, params, function (err) { err ? reject(err) : resolve(this); })),
    dbPath: dbPath
};

module.exports = dbOps;
