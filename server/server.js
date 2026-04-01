const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const bcrypt = require('bcryptjs');
const session = require('express-session');
const db = require('./db');

// Ensure upload directory exists in user data path to avoid asar read-only issues
const userDataPath = process.env.APPDATA || (process.platform === 'darwin' ? path.join(process.env.HOME, 'Library', 'Preferences') : path.join(process.env.HOME, '.local', 'share'));
const uploadDir = path.join(userDataPath, 'RestroMatePOS', 'uploads');
if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir, { recursive: true });
}

// Setup multer for food image uploads
const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        cb(null, uploadDir);
    },
    filename: (req, file, cb) => {
        cb(null, Date.now() + '-' + file.originalname);
    }
});
const upload = multer({ storage });

function startServer(port) {
    return new Promise((resolve, reject) => {
        const app = express();
        
        // Middleware
        app.use(cors());
        app.use(express.json());
        app.use(express.urlencoded({ extended: true }));
        
        // Serve frontend files from public
        app.use(express.static(path.join(__dirname, '..', 'public')));
        
        // Serve uploaded images securely
        app.use('/uploads', express.static(uploadDir));

        // Session
        app.use(session({
            secret: process.env.SESSION_SECRET || 'restromate-pos-secret-123',
            resave: false,
            saveUninitialized: false,
            cookie: { maxAge: 24 * 60 * 60 * 1000 } // 1 day
        }));

        // Auth Middleware
        const checkAuth = (req, res, next) => {
            if (req.session && req.session.userId) {
                next();
            } else {
                res.status(401).json({ error: 'Unauthorized' });
            }
        };

        const checkSuperAdminAuth = (req, res, next) => {
            if (req.session && req.session.superAdminId) {
                next();
            } else {
                res.status(401).json({ error: 'Super Admin Unauthorized' });
            }
        };

        // --- AUTH ROUTES ---
        app.post('/api/login', async (req, res) => {
            const { username, password } = req.body;
            try {
                const user = await db.get(`SELECT * FROM users WHERE username = ?`, [username]);
                if (!user) return res.status(401).json({ error: 'Invalid credentials' });
                
                const match = await bcrypt.compare(password, user.password);
                if (!match) return res.status(401).json({ error: 'Invalid credentials' });

                // Check Subscription Plan Status
                const plan = await db.get(`SELECT expiry_date FROM shop_plans WHERE shop_id = ? AND status = 'active' ORDER BY expiry_date DESC LIMIT 1`, [user.shop_id]);
                const isExpired = !plan || new Date(plan.expiry_date) < new Date();
                
                req.session.userId = user.id;
                req.session.shopId = user.shop_id;
                req.session.role = user.role;
                res.json({ success: true, user: { id: user.id, username: user.username, role: user.role, shopId: user.shop_id }, isExpired });
            } catch (err) {
                res.status(500).json({ error: err.message });
            }
        });

        // Super Admin Login
        app.post('/api/super-admin/login', async (req, res) => {
            const { username, password } = req.body;
            try {
                const admin = await db.get(`SELECT * FROM super_admins WHERE username = ?`, [username]);
                if (!admin) return res.status(401).json({ error: 'Invalid credentials' });
                
                const match = await bcrypt.compare(password, admin.password);
                if (!match) return res.status(401).json({ error: 'Invalid credentials' });
                
                req.session.superAdminId = admin.id;
                res.json({ success: true, user: { id: admin.id, username: admin.username, role: 'superadmin' } });
            } catch (err) {
                res.status(500).json({ error: err.message });
            }
        });

        app.post('/api/logout', (req, res) => {
            req.session.destroy();
            res.json({ success: true });
        });

        app.get('/api/me', (req, res) => {
            if (req.session && req.session.superAdminId) {
                res.json({ loggedIn: true, isSuperAdmin: true, role: 'superadmin' });
            } else if (req.session && req.session.userId) {
                res.json({ loggedIn: true, role: req.session.role, shopId: req.session.shopId });
            } else {
                res.json({ loggedIn: false });
            }
        });

        // --- SUPER ADMIN ROUTES ---
        app.get('/api/super-admin/dashboard/stats', checkSuperAdminAuth, async (req, res) => {
            try {
                const totalShops = await db.get(`SELECT COUNT(id) as count FROM shops`);
                const totalUsers = await db.get(`SELECT COUNT(id) as count FROM users`);
                const activeTrials = await db.get(`SELECT COUNT(id) as count FROM shop_plans WHERE status = 'active' AND expiry_date > ?`, [new Date().toISOString()]);
                const totalRevenue = await db.get(`SELECT SUM(total_amount) as total FROM sales`);
                res.json({
                    totalShops: totalShops.count || 0,
                    totalUsers: totalUsers.count || 0,
                    activeTrials: activeTrials.count || 0,
                    totalRevenue: totalRevenue.total || 0
                });
            } catch (err) {
                res.status(500).json({ error: err.message });
            }
        });

        app.get('/api/super-admin/shops', checkSuperAdminAuth, async (req, res) => {
            try {
                const shops = await db.all(`
                    SELECT s.*, sp.expiry_date, p.name as plan_name 
                    FROM shops s 
                    LEFT JOIN shop_plans sp ON s.id = sp.shop_id AND sp.status = 'active'
                    LEFT JOIN plans p ON sp.plan_id = p.id
                `);
                res.json(shops);
            } catch (err) {
                res.status(500).json({ error: err.message });
            }
        });

        app.post('/api/super-admin/shops', checkSuperAdminAuth, async (req, res) => {
            const { name, email, phone, address, plan_id, duration_days, admin_username, admin_password } = req.body;
            try {
                // Check if username already exists
                if (admin_username) {
                    const existingUser = await db.get(`SELECT id FROM users WHERE username = ?`, [admin_username]);
                    if (existingUser) return res.status(400).json({ error: 'Username already taken. Please choose another one.' });
                }

                const result = await db.run(
                    `INSERT INTO shops (name, email, phone, address) VALUES (?, ?, ?, ?)`,
                    [name, email, phone, address]
                );
                const shopId = result.lastID;
                if (plan_id) {
                    const expiry = new Date();
                    expiry.setDate(expiry.getDate() + (parseInt(duration_days) || 14));
                    await db.run(
                        `INSERT INTO shop_plans (shop_id, plan_id, start_date, expiry_date) VALUES (?, ?, ?, ?)`,
                        [shopId, plan_id, new Date().toISOString(), expiry.toISOString()]
                    );
                }

                // Auto-create Admin user
                if (admin_username && admin_password) {
                    const hash = await bcrypt.hash(admin_password, 10);
                    await db.run(
                        `INSERT INTO users (username, password, role, shop_id) VALUES (?, ?, ?, ?)`,
                        [admin_username, hash, 'admin', shopId]
                    );
                }

                res.json({ success: true });
            } catch (err) {
                res.status(500).json({ error: err.message });
            }
        });

        app.delete('/api/super-admin/shops/:id', checkSuperAdminAuth, async (req, res) => {
            try {
                // Prevent deleting the default branch (ID 1)
                if (req.params.id === '1') {
                    return res.status(403).json({ error: 'Cannot delete the Default Branch.' });
                }
                await db.run(`DELETE FROM shops WHERE id = ?`, [req.params.id]);
                res.json({ success: true });
            } catch (err) {
                res.status(500).json({ error: err.message });
            }
        });

        app.put('/api/super-admin/shops/:id/plan', checkSuperAdminAuth, async (req, res) => {
            const shopId = req.params.id;
            const { plan_id, duration_days } = req.body;
            try {
                // Invalidate existing active plans
                await db.run(`UPDATE shop_plans SET status = 'expired' WHERE shop_id = ? AND status = 'active'`, [shopId]);

                // Create new plan entry
                const expiry = new Date();
                expiry.setDate(expiry.getDate() + (parseInt(duration_days) || 30));
                
                await db.run(
                    `INSERT INTO shop_plans (shop_id, plan_id, start_date, expiry_date, status) VALUES (?, ?, ?, ?, 'active')`,
                    [shopId, plan_id, new Date().toISOString(), expiry.toISOString()]
                );
                
                res.json({ success: true, expiry_date: expiry.toISOString() });
            } catch (err) {
                res.status(500).json({ error: err.message });
            }
        });

        app.get('/api/super-admin/users', checkSuperAdminAuth, async (req, res) => {
            try {
                const users = await db.all(`
                    SELECT u.id, u.username, u.role, s.name as shop_name 
                    FROM users u
                    LEFT JOIN shops s ON u.shop_id = s.id
                `);
                res.json(users);
            } catch (err) {
                res.status(500).json({ error: err.message });
            }
        });

        app.post('/api/super-admin/users', checkSuperAdminAuth, async (req, res) => {
            const { username, password, role, shop_id } = req.body;
            try {
                const hash = await bcrypt.hash(password, 10);
                await db.run(
                    `INSERT INTO users (username, password, role, shop_id) VALUES (?, ?, ?, ?)`,
                    [username, hash, role || 'cashier', shop_id]
                );
                res.json({ success: true });
            } catch (err) {
                res.status(500).json({ error: err.message });
            }
        });

        app.put('/api/super-admin/users/:id/password', checkSuperAdminAuth, async (req, res) => {
            const { newPassword } = req.body;
            if (!newPassword || newPassword.trim() === '') {
                return res.status(400).json({ error: 'Password cannot be empty.' });
            }
            try {
                const hash = await bcrypt.hash(newPassword, 10);
                await db.run(`UPDATE users SET password = ? WHERE id = ?`, [hash, req.params.id]);
                res.json({ success: true });
            } catch (err) {
                res.status(500).json({ error: err.message });
            }
        });

        app.get('/api/super-admin/plans', checkSuperAdminAuth, async (req, res) => {
            try {
                const plans = await db.all(`SELECT * FROM plans`);
                res.json(plans);
            } catch (err) {
                res.status(500).json({ error: err.message });
            }
        });

        // --- DASHBOARD ROUTES ---
        app.get('/api/dashboard/stats', checkAuth, async (req, res) => {
            try {
                const today = new Date().toISOString().split('T')[0] + '%';
                const month = new Date().toISOString().substring(0, 7) + '%';
                const shopId = req.session.shopId;
                
                const todaySales = await db.get(`SELECT SUM(total_amount) as total FROM orders WHERE created_at LIKE ? AND shop_id = ?`, [today, shopId]);
                const monthSales = await db.get(`SELECT SUM(total_amount) as total FROM orders WHERE created_at LIKE ? AND shop_id = ?`, [month, shopId]);
                const totalOrders = await db.get(`SELECT COUNT(id) as count FROM orders WHERE shop_id = ?`, [shopId]);
                
                // Profit calculation
                const sqlProfit = `
                    SELECT SUM((oi.price - COALESCE(fi.cost_price, 0)) * oi.quantity) as totalProfit 
                    FROM order_items oi 
                    LEFT JOIN food_items fi ON oi.food_item_id = fi.id
                    WHERE oi.shop_id = ?
                `;
                const profitRow = await db.get(sqlProfit, [shopId]);

                res.json({
                    todaySales: todaySales.total || 0,
                    monthlySales: monthSales.total || 0,
                    totalOrders: totalOrders.count || 0,
                    totalProfit: profitRow.totalProfit || 0
                });
            } catch (err) {
                res.status(500).json({ error: err.message });
            }
        });

        app.get('/api/dashboard/low-stock', checkAuth, async (req, res) => {
            try {
                const items = await db.all(`
                    SELECT f.*, c.name as category_name 
                    FROM food_items f
                    LEFT JOIN categories c ON f.category_id = c.id
                    WHERE f.stock < 10 AND f.shop_id = ?
                `, [req.session.shopId]);
                res.json(items);
            } catch (err) {
                res.status(500).json({ error: err.message });
            }
        });

        // --- SETTINGS ROUTES ---
        app.get('/api/settings', async (req, res) => {
            try {
                // If logged in, get their shop settings. Otherwise default to shop 1 for unauthenticated pages
                const shopId = (req.session && req.session.shopId) ? req.session.shopId : 1;
                const settings = await db.get(`SELECT * FROM settings WHERE shop_id = ?`, [shopId]);
                res.json(settings || {});
            } catch (err) {
                res.status(500).json({ error: err.message });
            }
        });
        
        app.post('/api/settings', checkAuth, async (req, res) => {
            const { restaurant_name, address, phone, currency, receipt_size, auto_print, bill_prefix } = req.body;
            try {
                const shopId = req.session.shopId;
                const existing = await db.get(`SELECT id FROM settings WHERE shop_id = ?`, [shopId]);
                if (existing) {
                    await db.run(
                        `UPDATE settings SET restaurant_name = ?, address = ?, phone = ?, currency = ?, receipt_size = ?, auto_print = ?, bill_prefix = ? WHERE shop_id = ?`,
                        [restaurant_name, address, phone, currency, receipt_size, auto_print, bill_prefix || 'RM', shopId]
                    );
                } else {
                    await db.run(
                        `INSERT INTO settings (shop_id, restaurant_name, address, phone, currency, receipt_size, auto_print, bill_prefix) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
                        [shopId, restaurant_name, address, phone, currency, receipt_size, auto_print, bill_prefix || 'RM']
                    );
                }
                res.json({ success: true });
            } catch (err) {
                res.status(500).json({ error: err.message });
            }
        });

        // Backup database
        app.get('/api/settings/backup', checkAuth, (req, res) => {
            res.download(db.dbPath, 'backup-' + Date.now() + '.sqlite');
        });

        // Restore database
        app.post('/api/settings/restore', checkAuth, upload.single('database'), async (req, res) => {
            if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
            try {
                fs.copyFileSync(req.file.path, db.dbPath);
                fs.unlinkSync(req.file.path); // remove temp file
                res.json({ success: true, message: 'Database restored! Restarting app...' });
            } catch (err) {
                res.status(500).json({ error: err.message });
            }
        });

        // Upload Logo
        app.post('/api/settings/logo', checkAuth, upload.single('logo'), async (req, res) => {
            if (!req.file) return res.status(400).json({ error: 'No logo uploaded' });
            try {
                await db.run(`UPDATE settings SET logo_path = ? WHERE shop_id = ?`, [req.file.filename, req.session.shopId]);
                res.json({ success: true, filename: req.file.filename });
            } catch (err) {
                res.status(500).json({ error: err.message });
            }
        });

        // Clear Logo
        app.post('/api/settings/logo/clear', checkAuth, async (req, res) => {
            try {
                const shopId = req.session.shopId;
                const settings = await db.get(`SELECT logo_path FROM settings WHERE shop_id = ?`, [shopId]);
                if (settings && settings.logo_path) {
                    const filePath = path.join(__dirname, '..', 'public', 'uploads', settings.logo_path);
                    if (fs.existsSync(filePath)) {
                        fs.unlinkSync(filePath);
                    }
                }
                await db.run(`UPDATE settings SET logo_path = NULL WHERE shop_id = ?`, [shopId]);
                res.json({ success: true, message: 'Logo cleared successfully' });
            } catch (err) {
                res.status(500).json({ error: err.message });
            }
        });

        // Change Admin Password
        app.post('/api/settings/password', checkAuth, async (req, res) => {
            const { currentPassword, newPassword } = req.body;
            try {
                const user = await db.get(`SELECT * FROM users WHERE id = ?`, [req.session.userId]);
                const match = await bcrypt.compare(currentPassword, user.password);
                if (!match) return res.status(401).json({ error: 'Incorrect current password' });
                
                const hash = await bcrypt.hash(newPassword, 10);
                await db.run(`UPDATE users SET password = ? WHERE id = ?`, [hash, req.session.userId]);
                res.json({ success: true });
            } catch (err) {
                res.status(500).json({ error: err.message });
            }
        });

        // Clear All System Data (preserves admin user and settings)
        app.post('/api/settings/clear-all', checkAuth, async (req, res) => {
            try {
                const shopId = req.session.shopId;
                await db.run(`DELETE FROM order_items WHERE shop_id = ?`, [shopId]);
                await db.run(`DELETE FROM sales WHERE shop_id = ?`, [shopId]);
                await db.run(`DELETE FROM orders WHERE shop_id = ?`, [shopId]);
                await db.run(`DELETE FROM food_items WHERE shop_id = ?`, [shopId]);
                await db.run(`DELETE FROM categories WHERE shop_id = ?`, [shopId]);
                await db.run(`DELETE FROM restaurant_tables WHERE shop_id = ?`, [shopId]);
                res.json({ success: true, message: 'All system data has been cleared successfully.' });
            } catch (err) {
                res.status(500).json({ error: err.message });
            }
        });

        // --- CATEGORIES ROUTES ---
        app.get('/api/categories', checkAuth, async (req, res) => {
            const rows = await db.all(`SELECT * FROM categories WHERE shop_id = ?`, [req.session.shopId]);
            res.json(rows);
        });
        app.post('/api/categories', checkAuth, async (req, res) => {
            await db.run(`INSERT INTO categories (shop_id, name) VALUES (?, ?)`, [req.session.shopId, req.body.name]);
            res.json({ success: true });
        });
        app.delete('/api/categories/:id', checkAuth, async (req, res) => {
            await db.run(`DELETE FROM categories WHERE id = ? AND shop_id = ?`, [req.params.id, req.session.shopId]);
            res.json({ success: true });
        });

        // --- FOOD ITEMS ROUTES ---
        app.get('/api/food', checkAuth, async (req, res) => {
            const rows = await db.all(`
                SELECT f.*, c.name as category_name 
                FROM food_items f 
                LEFT JOIN categories c ON f.category_id = c.id
                WHERE f.shop_id = ?
            `, [req.session.shopId]);
            res.json(rows);
        });

        app.post('/api/food', checkAuth, upload.single('image'), async (req, res) => {
            const { category_id, name, cost_price, selling_price, stock } = req.body;
            const image = req.file ? req.file.filename : null;
            if (cost_price < 0 || selling_price < 0 || stock < 0) {
                return res.status(400).json({ error: 'Prices and stock cannot be negative' });
            }
            try {
                await db.run(
                    `INSERT INTO food_items (shop_id, category_id, name, image, cost_price, selling_price, stock) VALUES (?, ?, ?, ?, ?, ?, ?)`,
                    [req.session.shopId, category_id, name, image, cost_price, selling_price, stock]
                );
                res.json({ success: true });
            } catch (err) {
                res.status(500).json({ error: err.message });
            }
        });

        app.put('/api/food/:id/stock', checkAuth, async (req, res) => {
            const { stock } = req.body;
            if (stock < 0) return res.status(400).json({ error: 'Stock cannot be negative' });
            try {
                await db.run(`UPDATE food_items SET stock = ? WHERE id = ? AND shop_id = ?`, [stock, req.params.id, req.session.shopId]);
                res.json({ success: true });
            } catch (err) {
                res.status(500).json({ error: err.message });
            }
        });

        app.delete('/api/food/:id', checkAuth, async (req, res) => {
            await db.run(`DELETE FROM food_items WHERE id = ? AND shop_id = ?`, [req.params.id, req.session.shopId]);
            res.json({ success: true });
        });

        // --- TABLES ROUTES ---
        app.get('/api/tables', checkAuth, async (req, res) => {
            const rows = await db.all(`SELECT * FROM restaurant_tables WHERE shop_id = ?`, [req.session.shopId]);
            res.json(rows);
        });
        app.post('/api/tables', checkAuth, async (req, res) => {
            await db.run(`INSERT INTO restaurant_tables (shop_id, name, status) VALUES (?, ?, 'Available')`, [req.session.shopId, req.body.name]);
            res.json({ success: true });
        });
        app.put('/api/tables/:id', checkAuth, async (req, res) => {
            await db.run(`UPDATE restaurant_tables SET status = ? WHERE id = ? AND shop_id = ?`, [req.body.status, req.params.id, req.session.shopId]);
            res.json({ success: true });
        });
        app.delete('/api/tables/:id', checkAuth, async (req, res) => {
            await db.run(`DELETE FROM restaurant_tables WHERE id = ? AND shop_id = ?`, [req.params.id, req.session.shopId]);
            res.json({ success: true });
        });

        // --- POS / ORDERS ROUTES ---
        app.post('/api/orders', checkAuth, async (req, res) => {
            const { table_id, subtotal, discount, total_amount, payment_method, items } = req.body;
            try {
                const shopId = req.session.shopId;
                
                // Get bill prefix from settings
                const settings = await db.get(`SELECT bill_prefix FROM settings WHERE shop_id = ?`, [shopId]);
                const prefix = (settings && settings.bill_prefix) || 'RM';

                // Get next bill number for THIS shop
                const lastOrder = await db.get(`SELECT id FROM orders WHERE shop_id = ? ORDER BY id DESC LIMIT 1`, [shopId]);
                const nextNum = (lastOrder ? lastOrder.id + 1 : 1);
                const billNumber = `${prefix}-${String(nextNum).padStart(4, '0')}`;

                const orderResult = await db.run(
                    `INSERT INTO orders (shop_id, bill_number, table_id, subtotal, discount, total_amount, payment_method) VALUES (?, ?, ?, ?, ?, ?, ?)`,
                    [shopId, billNumber, table_id || null, subtotal, discount, total_amount, payment_method]
                );
                const orderId = orderResult.lastID;

                // Update bill_number with actual ID to ensure accuracy inside this shop's sequence
                const orderCountResult = await db.get(`SELECT COUNT(id) as count FROM orders WHERE shop_id = ?`, [shopId]);
                const countNum = orderCountResult ? orderCountResult.count : 1;
                const actualBillNumber = `${prefix}-${String(countNum).padStart(4, '0')}`;
                
                if (actualBillNumber !== billNumber) {
                    await db.run(`UPDATE orders SET bill_number = ? WHERE id = ? AND shop_id = ?`, [actualBillNumber, orderId, shopId]);
                }

                for (let item of items) {
                    await db.run(
                        `INSERT INTO order_items (shop_id, order_id, food_item_id, quantity, price) VALUES (?, ?, ?, ?, ?)`,
                        [shopId, orderId, item.id, item.qty, item.selling_price]
                    );

                    await db.run(`UPDATE food_items SET stock = stock - ? WHERE id = ? AND shop_id = ?`, [item.qty, item.id, shopId]);
                }

                if (table_id) {
                    await db.run(`UPDATE restaurant_tables SET status = 'Available' WHERE id = ? AND shop_id = ?`, [table_id, shopId]);
                }

                // Sales table insertion
                await db.run(`INSERT INTO sales (shop_id, order_id, total_amount) VALUES (?, ?, ?)`, [shopId, orderId, total_amount]);

                res.json({ success: true, orderId, billNumber: actualBillNumber });
            } catch (err) {
                res.status(500).json({ error: err.message });
            }
        });

        app.get('/api/orders', checkAuth, async (req, res) => {
            const type = req.query.type; // daily or monthly
            const shopId = req.session.shopId;
            let query = `SELECT * FROM orders WHERE shop_id = ?`;
            let params = [shopId];
            if (type === 'daily') {
                const today = new Date().toISOString().split('T')[0] + '%';
                query += ` AND created_at LIKE ?`;
                params.push(today);
            } else if (type === 'monthly') {
                const month = new Date().toISOString().substring(0, 7) + '%';
                query += ` AND created_at LIKE ?`;
                params.push(month);
            }
            query += ` ORDER BY created_at DESC`;
            const rows = await db.all(query, params);
            res.json(rows);
        });

        // Catch-all route to serve index.html for SPA (optional)
        app.get('*', (req, res) => {
            res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
        });

        const server = app.listen(port, () => {
            resolve(server);
        }).on('error', (err) => {
            reject(err);
        });
    });
}

module.exports = startServer;
