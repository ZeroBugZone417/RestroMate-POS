// Global State
let config = {};
let cart = [];
let foodItems = [];
let categories = [];
let tables = [];
let currentUser = null;

// Base API URL (Assuming Electron loads localhost:3456)
const API_URL = '/api';

// On Load Initialization
document.addEventListener('DOMContentLoaded', async () => {
    checkSession();

    // Event Listeners for Nav
    document.querySelectorAll('.nav-item').forEach(el => {
        el.addEventListener('click', (e) => {
            const target = e.target.getAttribute('data-target');
            switchView(target);
            document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
            e.target.classList.add('active');
        });
    });

    // POS Cart Events
    document.getElementById('cart-discount').addEventListener('input', updateCartTotals);
    document.getElementById('set-bill-prefix').addEventListener('input', updateBillPrefixPreview);
    document.getElementById('pay-tendered').addEventListener('focus', (e) => {
        e.target.select();
    });

    document.getElementById('pay-tendered').addEventListener('input', (e) => {
        const { total } = getCartTotals();
        const tendered = parseFloat(e.target.value) || 0;
        const changeGroup = document.getElementById('cash-change-group');
        const changeDisplay = document.getElementById('pay-change');
        if (tendered >= total) {
            changeGroup.style.display = 'block';
            changeDisplay.innerText = (tendered - total).toFixed(2);
        } else {
            changeGroup.style.display = 'none';
        }
    });

    document.getElementById('pay-tendered').addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            processCheckout();
        }
    });

    document.getElementById('pay-method').addEventListener('change', (e) => {
        const method = e.target.value;
        const group = document.getElementById('cash-tendered-group');
        group.style.display = method === 'Cash' ? 'block' : 'none';
        
        if (method === 'Cash') {
            setTimeout(() => {
                const input = document.getElementById('pay-tendered');
                input.focus();
                input.select();
            }, 50);
        }
    });

    // Form Submissions
    document.getElementById('login-form').addEventListener('submit', handleLogin);
    document.getElementById('logout-btn').addEventListener('click', handleLogout);
    document.getElementById('form-add-table').addEventListener('submit', handleAddTable);
    document.getElementById('form-add-category').addEventListener('submit', handleAddCategory);
    document.getElementById('form-add-food').addEventListener('submit', handleAddFood);
    document.getElementById('settings-form').addEventListener('submit', handleSaveSettings);
    document.getElementById('password-form').addEventListener('submit', handlePasswordChange);
    document.getElementById('btn-confirm-payment').addEventListener('click', processCheckout);
    document.getElementById('btn-save-image').addEventListener('click', saveBillAsImage);
    document.getElementById('btn-print-bill').addEventListener('click', reprintBill);

    // Super Admin Forms
    document.getElementById('form-super-shop')?.addEventListener('submit', handleSuperAddShop);
    document.getElementById('form-super-user')?.addEventListener('submit', handleSuperAddUser);
    document.getElementById('form-super-reset-pass')?.addEventListener('submit', handleSuperResetPassword);
    document.getElementById('form-super-edit-plan')?.addEventListener('submit', handleSuperEditPlan);
});

// System State & Auth
async function checkSession() {
    try {
        const res = await fetch(`${API_URL}/me`);
        const data = await res.json();
        if (data.loggedIn) {
            currentUser = data;
            showApp(data);
        } else {
            showLogin();
        }
    } catch (e) { showLogin(); }
}

function showLogin() {
    document.getElementById('auth-container').style.display = 'flex';
    document.getElementById('app-container').style.display = 'none';
}

function showApp(userData) {
    document.getElementById('auth-container').style.display = 'none';
    document.getElementById('app-container').style.display = 'flex';
    
    // Configure Sidebar
    if (userData.isSuperAdmin) {
        document.querySelectorAll('.shop-nav').forEach(el => el.style.display = 'none');
        document.querySelectorAll('.super-nav').forEach(el => el.style.display = 'block');
        switchView('super-dashboard');
    } else {
        document.querySelectorAll('.shop-nav').forEach(el => el.style.display = 'block');
        document.querySelectorAll('.super-nav').forEach(el => el.style.display = 'none');
        fetchSettings();
        switchView('dashboard');
    }
}

async function handleLogin(e) {
    e.preventDefault();
    const u = document.getElementById('login-username').value;
    const p = document.getElementById('login-password').value;
    const isSuper = document.getElementById('login-is-super').checked;
    
    const endpoint = isSuper ? `${API_URL}/super-admin/login` : `${API_URL}/login`;
    
    const res = await fetch(endpoint, {
        method: 'POST', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({username: u, password: p})
    });
    
    const data = await res.json();
    const err = document.getElementById('login-error');
    
    if (res.ok && data.success) {
        if (!isSuper && data.isExpired) {
            err.style.display = 'block';
            err.innerText = 'Your subscription trial has expired! Please contact the administrator.';
            return;
        }
        err.style.display = 'none';
        checkSession();
    } else {
        err.style.display = 'block';
        err.innerText = data.error || 'Invalid credentials!';
    }
}

async function handleLogout() {
    await fetch(`${API_URL}/logout`, { method: 'POST' });
    currentUser = null;
    showLogin();
}

function switchView(viewId) {
    document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
    document.getElementById('view-' + viewId).classList.add('active');

    // Shop Admin Views
    if (viewId === 'dashboard') loadDashboard();
    if (viewId === 'pos') loadPOS();
    if (viewId === 'menu') loadMenu();
    if (viewId === 'tables') loadTables();
    if (viewId === 'inventory') loadInventory();
    if (viewId === 'reports') loadReports('daily');

    // Super Admin Views
    if (viewId === 'super-dashboard') loadSuperDashboard();
    if (viewId === 'super-shops') loadSuperShops();
    if (viewId === 'super-users') loadSuperUsers();
}

async function fetchSettings() {
    const res = await fetch(`${API_URL}/settings`);
    config = await res.json();
    document.getElementById('set-name').value = config.restaurant_name;
    document.getElementById('set-address').value = config.address;
    document.getElementById('set-phone').value = config.phone;
    document.getElementById('set-currency').value = config.currency;
    document.getElementById('set-receipt-size').value = config.receipt_size || '80mm';
    document.getElementById('set-auto-print').checked = config.auto_print === 1;
    document.getElementById('set-bill-prefix').value = config.bill_prefix || 'RM';
    updateBillPrefixPreview();

    if (config.logo_path) {
        const logoUrl = `/uploads/${config.logo_path}`;
        document.getElementById('settings-logo-preview').src = logoUrl;
        document.getElementById('settings-logo-preview').style.display = 'block';
        document.getElementById('print-logo').src = logoUrl;
        document.getElementById('print-logo').style.display = 'block';
    } else {
        document.getElementById('settings-logo-preview').style.display = 'none';
        document.getElementById('settings-logo-preview').src = '';
        document.getElementById('print-logo').style.display = 'none';
        document.getElementById('print-logo').src = '';
    }
}

function updateBillPrefixPreview() {
    const prefix = (document.getElementById('set-bill-prefix').value || 'RM').toUpperCase();
    const preview = document.getElementById('bill-prefix-preview');
    if (preview) preview.innerText = `${prefix}-0001`;
}

// DASHBOARD
async function loadDashboard() {
    try {
        const res = await fetch(`${API_URL}/dashboard/stats`);
        const stats = await res.json();
        document.getElementById('dash-today-sales').innerText = `${config.currency} ${stats.todaySales.toFixed(2)}`;
        document.getElementById('dash-month-sales').innerText = `${config.currency} ${stats.monthlySales.toFixed(2)}`;
        document.getElementById('dash-profit').innerText = `${config.currency} ${stats.totalProfit.toFixed(2)}`;
        document.getElementById('dash-total-orders').innerText = stats.totalOrders;

        const stockRes = await fetch(`${API_URL}/dashboard/low-stock`);
        const lowStocks = await stockRes.json();
        const tb = document.getElementById('low-stock-list');
        tb.innerHTML = lowStocks.map(item => `
            <tr>
                <td>${item.name}</td>
                <td>${item.category_name || 'N/A'}</td>
                <td style="color:var(--danger); font-weight:bold;">${item.stock} qty</td>
            </tr>
        `).join('') || `<tr><td colspan="3">Stock levels are healthy.</td></tr>`;
    } catch (e) {
        console.error(e);
    }
}

// POS TERMINAL
async function loadPOS() {
    await fetchCategories();
    await fetchFood();
    await fetchTables();

    // Populate POS Table select
    const ts = document.getElementById('pos-table-select');
    ts.innerHTML = `<option value="">Walk-in / Takeaway</option>` + 
        tables.filter(t => t.status === 'Available').map(t => `<option value="${t.id}">${t.name}</option>`).join('');

    renderPOSFood();
}

async function fetchCategories() {
    try {
        const res = await fetch(`${API_URL}/categories`);
        if (!res.ok) throw new Error("Failed to load categories");
        categories = await res.json();
        
        // POS filter
        const catDiv = document.getElementById('pos-categories');
        if (catDiv) {
            catDiv.innerHTML = `<div class="cat-pill active" onclick="filterPOS(event, 'all')">All Items</div>` + 
                categories.map(c => `<div class="cat-pill" id="cat-pill-${c.id}" onclick="filterPOS(event, ${c.id})">${c.name}</div>`).join('');
        }

        // Admin category list (Menu Management)
        const adminCatDiv = document.getElementById('category-list-admin');
        if (adminCatDiv) {
            adminCatDiv.innerHTML = categories.map(c => `
                <div class="glass-panel" style="padding: 8px 12px; display: flex; align-items: center; gap: 10px; border-radius: 12px;">
                    <span>${c.name}</span>
                    <button class="btn-danger" style="padding: 2px 6px; font-size: 10px; border-radius: 4px;" onclick="deleteCategory(${c.id})">&times;</button>
                </div>
            `).join('') || '<p class="text-muted">No categories added yet.</p>';
        }
    } catch (e) {
        console.error(e);
    }
}

async function fetchFood() {
    const res = await fetch(`${API_URL}/food`);
    foodItems = await res.json();
}

function filterPOS(e, id) {
    document.querySelectorAll('.cat-pill').forEach(el => el.classList.remove('active'));
    
    // Find the actual button/element
    const target = e ? e.currentTarget : null;

    if (id === 'all') {
        if (target) target.classList.add('active');
        renderPOSFood(foodItems);
    } else {
        if (target) target.classList.add('active');
        else document.getElementById(`cat-pill-${id}`).classList.add('active');
        renderPOSFood(foodItems.filter(f => f.category_id === id));
    }
}

function renderPOSFood(items = foodItems) {
    const grid = document.getElementById('pos-food-grid');
    grid.innerHTML = items.map(f => `
        <div class="food-card" onclick="addToCart(${f.id})">
            <img class="food-img" src="${f.image ? '/uploads/'+f.image : 'https://placehold.co/400x300?text=No+Image'}" alt="${f.name}">
            <div class="food-info">
                <h4>${f.name}</h4>
                <div class="food-price">${config.currency} ${f.selling_price.toFixed(2)}</div>
                ${f.stock < 10 ? `<small style="color:var(--danger)">Stock: ${f.stock}</small>` : ''}
            </div>
        </div>
    `).join('');
}

// CART LOGIC
function addToCart(id) {
    const item = foodItems.find(f => f.id === id);
    if (item.stock < 1) {
        alert("Out of stock!");
        return;
    }
    const cartItem = cart.find(c => c.id === id);
    if (cartItem) {
        if (cartItem.qty < item.stock) cartItem.qty++;
        else alert("Not enough stock!");
    } else {
        cart.push({...item, qty: 1});
    }
    renderCart();
}

function changeQty(id, delta) {
    const item = cart.find(c => c.id === id);
    if(item) {
        const orig = foodItems.find(f => f.id === id);
        if (item.qty + delta > orig.stock) return alert('Not enough stock!');
        item.qty += delta;
        if (item.qty <= 0) cart = cart.filter(c => c.id !== id);
    }
    renderCart();
}

function renderCart() {
    const cDiv = document.getElementById('cart-items-container');
    cDiv.innerHTML = cart.map(c => `
        <div class="cart-item">
            <div>
                <strong>${c.name}</strong><br>
                <small>${c.qty} x ${config.currency} ${c.selling_price.toFixed(2)}</small>
            </div>
            <div class="cart-controls">
                <button onclick="changeQty(${c.id}, -1)">-</button>
                <span>${c.qty}</span>
                <button onclick="changeQty(${c.id}, 1)">+</button>
            </div>
        </div>
    `).join('');
    updateCartTotals();
}

function getCartTotals() {
    const subtotal = cart.reduce((acc, curr) => acc + (curr.selling_price * curr.qty), 0);
    const discount = parseFloat(document.getElementById('cart-discount').value) || 0;
    const total = Math.max(0, subtotal - discount);
    return { subtotal, discount, total };
}

function updateCartTotals() {
    const { subtotal, total } = getCartTotals();
    const currency = config.currency || 'LKR';
    document.getElementById('cart-subtotal').innerText = `${currency} ${subtotal.toFixed(2)}`;
    document.getElementById('cart-total').innerText = `${currency} ${total.toFixed(2)}`;
    document.getElementById('pay-total-display').innerText = `${currency} ${total.toFixed(2)}`;
}

function openPaymentModal() {
    if (cart.length === 0) return alert('Cart is empty!');
    updateCartTotals();
    document.getElementById('pay-method').value = 'Cash';
    document.getElementById('cash-tendered-group').style.display = 'block';
    document.getElementById('pay-tendered').value = '';
    document.getElementById('cash-change-group').style.display = 'none';
    document.getElementById('modal-payment').style.display = 'flex';
    document.getElementById('btn-save-image').style.display = 'none';
    document.getElementById('btn-print-bill').style.display = 'none';

    // Reset Confirm Button
    const confirmBtn = document.getElementById('btn-confirm-payment');
    confirmBtn.innerText = "Confirm & Print Bill";
    confirmBtn.classList.remove('btn-success');
    confirmBtn.classList.add('btn-primary');
    confirmBtn.onclick = null; // Remove the "New Order" override
    
    // Explicitly focus with a tiny delay to ensure rendering is complete
    setTimeout(() => {
        const input = document.getElementById('pay-tendered');
        input.focus();
        input.select();
    }, 100);
}

async function processCheckout() {
    if (cart.length === 0) return;
    const { subtotal, discount, total } = getCartTotals();
    const method = document.getElementById('pay-method').value;
    const tendered = parseFloat(document.getElementById('pay-tendered').value) || 0;
    const tableId = document.getElementById('pos-table-select').value;

    if (method === 'Cash' && tendered < total) return alert("Insufficient cash tendered.");

    try {
        const res = await fetch(`${API_URL}/orders`, {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({
                table_id: tableId || null,
                subtotal, discount, total_amount: total,
                payment_method: method,
                items: cart
            })
        });
        const data = await res.json();
        if (data.success) {
            printReceipt(data.billNumber || data.orderId);
            document.getElementById('btn-save-image').style.display = 'block';
            document.getElementById('btn-print-bill').style.display = 'block';
            
            if (config.auto_print) {
                setTimeout(() => window.print(), 500);
            }

            // Change the confirm button to "New Order" to allow closing or re-printing
            const confirmBtn = document.getElementById('btn-confirm-payment');
            confirmBtn.innerText = "New Order / Close";
            confirmBtn.classList.replace('btn-primary', 'btn-success');
            confirmBtn.onclick = () => {
                location.reload(); // Simplest way to reset everything for a new order
            };

            cart = [];
            document.getElementById('cart-discount').value = '0';
            document.getElementById('pos-table-select').value = '';
            renderCart();
            loadPOS(); // refresh stock
        }
    } catch (e) { alert("Checkout failed!"); }
}

function printReceipt(orderId) {
    const { subtotal, discount, total } = getCartTotals();
    
    // Apply receipt size class
    const printArea = document.getElementById('print-area');
    printArea.className = ''; // reset
    printArea.classList.add('receipt-' + (config.receipt_size || '80mm'));

    document.getElementById('print-restro-name').innerText = config.restaurant_name;
    document.getElementById('print-restro-address').innerText = config.address;
    document.getElementById('print-restro-phone').innerText = config.phone;
    document.getElementById('print-date').innerText = new Date().toLocaleString();
    document.getElementById('print-order-id').innerText = orderId;
    document.getElementById('print-pay-method').innerText = document.getElementById('pay-method').value;

    document.getElementById('print-items').innerHTML = cart.map(c => `
        <tr>
            <td class="col-qty">${c.qty}</td>
            <td class="col-item">${c.name}</td>
            <td class="col-amt">${(c.selling_price * c.qty).toFixed(2)}</td>
        </tr>
    `).join('');

    // Generate Barcode if library is loaded
    if (typeof JsBarcode !== 'undefined') {
        try {
            JsBarcode("#receipt-barcode", orderId.toString(), {
                format: "CODE128",
                width: 1.5,
                height: 40,
                displayValue: true,
                fontSize: 12,
                margin: 0
            });
            document.getElementById('receipt-barcode').style.display = 'inline-block';
        } catch(e) { console.error('Barcode error', e); }
    }

    document.getElementById('print-subtotal').innerText = subtotal.toFixed(2);
    document.getElementById('print-discount').innerText = discount.toFixed(2);
    document.getElementById('print-total').innerText = total.toFixed(2);

    document.getElementById('print-area').style.display = 'block';
    window.print();
    document.getElementById('print-area').style.display = 'none';
}

function saveBillAsImage() {
    const printArea = document.getElementById('print-area');
    const originalDisplay = printArea.style.display;
    
    // Aggressively make sure print-area is ready
    printArea.classList.add('capturing');
    printArea.style.display = 'block';
    printArea.style.visibility = 'visible';
    printArea.style.opacity = '1';
    
    // Small delay to ensure CSS applies and images load
    setTimeout(async () => {
        try {
            console.log("Starting image capture...");
            if (typeof html2canvas === 'undefined') {
                alert("Error: html2canvas library not found. Please check your internet connection.");
                return;
            }

            // Fallback for dimensions
            if (printArea.offsetWidth === 0) {
                 printArea.style.width = '350px';
            }

            const canvas = await html2canvas(printArea, {
                scale: 2, 
                useCORS: true,
                allowTaint: true,
                backgroundColor: '#ffffff',
                logging: true,
                onclone: (clonedDoc) => {
                    const el = clonedDoc.getElementById('print-area');
                    el.style.display = 'block';
                    el.style.visibility = 'visible';
                    el.style.position = 'static';
                }
            });

            console.log("Canvas generated, size:", canvas.width, "x", canvas.height);
            const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
            
            if (!dataUrl || dataUrl.length < 100) {
                throw new Error("Canvas toDataURL failed or returned empty data.");
            }

            const link = document.createElement('a');
            link.style.display = 'none';
            document.body.appendChild(link);
            
            const now = new Date();
            const dateStr = now.toISOString().split('T')[0];
            const timeStr = now.toTimeString().split(' ')[0].replace(/:/g, '-').slice(0, 5);
            
            link.download = `Receipt-${dateStr}-${timeStr}.jpg`;
            link.href = dataUrl;
            
            // Trigger download
            link.click();
            
            // Fallback for some environments
            setTimeout(() => {
                if (document.body.contains(link)) document.body.removeChild(link);
            }, 1000);
            
            // Success feedback
            const toast = document.createElement('div');
            toast.innerText = "JPG Downloaded!";
            toast.style = "position:fixed; top:20px; right:20px; background:#27ae60; color:white; padding:15px 25px; border-radius:8px; z-index:10000; box-shadow:0 4px 12px rgba(0,0,0,0.2);";
            document.body.appendChild(toast);
            setTimeout(() => toast.remove(), 3000);

            // Cleanup UI
            printArea.classList.remove('capturing');
            printArea.style.display = originalDisplay;
            document.getElementById('btn-save-image').style.display = 'none';
        } catch (err) {
            console.error("Capture Error:", err);
            alert("Capture Failed: " + err.message);
            printArea.classList.remove('capturing');
            printArea.style.display = originalDisplay;
        }
    }, 300);
}

// TABLES MANAGEMENT
async function fetchTables() {
    const res = await fetch(`${API_URL}/tables`);
    tables = await res.json();
}
async function loadTables() {
    await fetchTables();
    const grid = document.getElementById('tables-grid');
    grid.innerHTML = tables.map(t => `
        <div class="glass-panel table-card ${t.status.toLowerCase()}">
            <h3>${t.name}</h3>
            <span class="text-muted">${t.status}</span>
            <div style="margin-top: 10px; display:flex; gap:5px;">
                <button onclick="updateTableStatus(${t.id}, 'Available')" style="font-size:10px; padding:3px; background:var(--success); color:#000; border:none;">Clear</button>
                <button onclick="updateTableStatus(${t.id}, 'Occupied')" style="font-size:10px; padding:3px; background:var(--danger); color:#fff; border:none;">Occupy</button>
                <button onclick="deleteTable(${t.id})" style="font-size:10px; padding:3px; background:transparent; color:#fff; border:1px solid #fff;">Del</button>
            </div>
        </div>
    `).join('') || `<p>No tables configured.</p>`;
}
async function handleAddTable(e) {
    e.preventDefault();
    const name = document.getElementById('table-name').value;
    await fetch(`${API_URL}/tables`, {
        method: 'POST', headers: {'Content-Type':'application/json'},
        body: JSON.stringify({name})
    });
    document.getElementById('modal-add-table').style.display = 'none';
    loadTables();
}
async function updateTableStatus(id, status) {
    await fetch(`${API_URL}/tables/${id}`, {
        method: 'PUT', headers: {'Content-Type':'application/json'},
        body: JSON.stringify({status})
    });
    loadTables();
}
async function deleteTable(id) {
    if(confirm('Delete table?')) {
        await fetch(`${API_URL}/tables/${id}`, {method:'DELETE'});
        loadTables();
    }
}

// MENU MANAGEMENT
async function loadMenu() {
    await fetchCategories();
    await fetchFood();
    const tb = document.getElementById('menu-table-body');
    tb.innerHTML = foodItems.map(f => `
        <tr>
            <td><img src="${f.image ? '/uploads/'+f.image : ''}" width="40" height="40" style="object-fit:cover; border-radius:4px;"></td>
            <td>${f.name}</td>
            <td>${f.category_name || 'N/A'}</td>
            <td>${f.cost_price.toFixed(2)}</td>
            <td>${f.selling_price.toFixed(2)}</td>
            <td>${f.stock}</td>
            <td><button class="btn btn-danger" onclick="deleteFood(${f.id})">Delete</button></td>
        </tr>
    `).join('');
}
async function handleAddCategory(e) {
    e.preventDefault();
    const name = document.getElementById('cat-name').value;
    await fetch(`${API_URL}/categories`, {
        method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({name})
    });
    document.getElementById('modal-add-category').style.display = 'none';
    document.getElementById('form-add-category').reset();
    loadMenu();
}
function openAddFoodModal() {
    if (categories.length === 0) {
        alert("Please add a Category first using the '+ Category' button before adding food items.");
        return;
    }
    document.getElementById('food-category').innerHTML = `<option value="" disabled selected>Select a Category</option>` + categories.map(c => `<option value="${c.id}">${c.name}</option>`).join('');
    document.getElementById('modal-add-food').style.display = 'flex';
}
async function handleAddFood(e) {
    e.preventDefault();
    const fd = new FormData();
    fd.append('name', document.getElementById('food-name').value);
    fd.append('category_id', document.getElementById('food-category').value);
    fd.append('cost_price', document.getElementById('food-cost').value);
    fd.append('selling_price', document.getElementById('food-price').value);
    fd.append('stock', document.getElementById('food-stock').value);
    
    const file = document.getElementById('food-image').files[0];
    if (file) fd.append('image', file);

    await fetch(`${API_URL}/food`, { method: 'POST', body: fd });
    document.getElementById('modal-add-food').style.display = 'none';
    document.getElementById('form-add-food').reset();
    loadMenu();
}
async function deleteFood(id) {
    if(confirm('Delete food item?')) {
        await fetch(`${API_URL}/food/${id}`, {method:'DELETE'});
        loadMenu();
    }
}

// INVENTORY
async function loadInventory() {
    await fetchFood();
    const tb = document.getElementById('inventory-table-body');
    tb.innerHTML = foodItems.map(f => `
        <tr>
            <td>${f.name}</td>
            <td><strong>${f.stock}</strong></td>
            <td>${f.stock < 10 ? '<span style="color:var(--danger)">Low Stock</span>' : '<span style="color:var(--success)">Healthy</span>'}</td>
            <td>
                <button class="btn" style="padding: 5px 10px;" onclick="promptStockUpdate(${f.id})">+ Stock</button>
            </td>
        </tr>
    `).join('');
}
async function promptStockUpdate(id) {
    const newStock = prompt("Enter new stock quantity:");
    if (newStock === null) return;
    
    const qty = parseInt(newStock);
    if (isNaN(qty) || qty < 0) return alert("Invalid stock quantity.");

    try {
        const res = await fetch(`${API_URL}/food/${id}/stock`, {
            method: 'PUT',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({ stock: qty })
        });
        if (res.ok) {
            loadInventory();
        } else {
            alert("Failed to update stock.");
        }
    } catch (e) {
        console.error(e);
        alert("Stock update error.");
    }
}

async function deleteCategory(id) {
    if (!confirm("Are you sure you want to delete this category? Items in this category will become uncategorized.")) return;
    try {
        const res = await fetch(`${API_URL}/categories/${id}`, { method: 'DELETE' });
        if (res.ok) {
            fetchCategories(); // Refresh lists
            loadMenu(); // Refresh item table
        }
    } catch (e) {
        console.error(e);
        alert("Delete failed.");
    }
}

// REPORTS
async function loadReports(type) {
    const res = await fetch(`${API_URL}/orders?type=${type}`);
    const orders = await res.json();
    const tb = document.getElementById('reports-table-body');
    tb.innerHTML = orders.map(o => `
        <tr>
            <td>${o.bill_number || '#' + o.id}</td>
            <td>${new Date(o.created_at).toLocaleString()}</td>
            <td>${o.payment_method}</td>
            <td>${o.discount.toFixed(2)}</td>
            <td><strong>${config.currency} ${o.total_amount.toFixed(2)}</strong></td>
        </tr>
    `).join('') || `<tr><td colspan="5">No sales found for this period.</td></tr>`;
}

// SETTINGS
async function handleSaveSettings(e) {
    e.preventDefault();
    const fd = {
        restaurant_name: document.getElementById('set-name').value,
        address: document.getElementById('set-address').value,
        phone: document.getElementById('set-phone').value,
        currency: document.getElementById('set-currency').value,
        receipt_size: document.getElementById('set-receipt-size').value,
        auto_print: document.getElementById('set-auto-print').checked ? 1 : 0,
        bill_prefix: document.getElementById('set-bill-prefix').value.toUpperCase() || 'RM'
    };
    await fetch(`${API_URL}/settings`, {
        method: 'POST', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(fd)
    });
    const msg = document.getElementById('settings-msg');
    msg.innerText = 'Settings Saved!';
    setTimeout(() => msg.innerText='', 3000);
    fetchSettings();
}

async function uploadLogo() {
    const fileInput = document.getElementById('set-logo');
    if (!fileInput.files[0]) return alert("Please select a file first.");
    
    const fd = new FormData();
    fd.append('logo', fileInput.files[0]);

    try {
        const res = await fetch(`${API_URL}/settings/logo`, { method: 'POST', body: fd });
        const data = await res.json();
        if (data.success) {
            alert("Logo uploaded successfully!");
            fetchSettings();
        }
    } catch (e) { alert("Upload failed!"); }
}

async function clearLogo() {
    if (!confirm("Are you sure you want to remove the restaurant logo?")) return;
    try {
        const res = await fetch(`${API_URL}/settings/logo/clear`, { method: 'POST' });
        const data = await res.json();
        if (data.success) {
            alert("Logo removed successfully!");
            document.getElementById('set-logo').value = '';
            fetchSettings();
        }
    } catch (e) { alert("Clear failed!"); }
}

function backupDatabase() {
    window.location.href = `${API_URL}/settings/backup`;
}

async function restoreDatabase(input) {
    if (!input.files[0]) return;
    if (!confirm("Warning: This will overwrite your entire database. Continue?")) return;

    const fd = new FormData();
    fd.append('database', input.files[0]);

    try {
        const res = await fetch(`${API_URL}/settings/restore`, { method: 'POST', body: fd });
        const data = await res.json();
        if (data.success) {
            alert(data.message);
            location.reload();
        }
    } catch (e) { alert("Restore failed!"); }
}

async function handlePasswordChange(e) {
    e.preventDefault();
    const currentPassword = document.getElementById('pass-current').value;
    const newPassword = document.getElementById('pass-new').value;
    const confirmPassword = document.getElementById('pass-confirm').value;

    if (newPassword !== confirmPassword) return alert("Passwords do not match!");

    try {
        const res = await fetch(`${API_URL}/settings/password`, {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({ currentPassword, newPassword })
        });
        const msg = document.getElementById('password-msg');
        if (res.ok) {
            msg.style.color = 'var(--success)';
            msg.innerText = 'Password changed successfully!';
            e.target.reset();
        } else {
            const data = await res.json();
            msg.style.color = 'var(--danger)';
            msg.innerText = data.error || 'Failed to change password.';
        }
        setTimeout(() => msg.innerText='', 3000);
    } catch (e) { alert("Error changing password."); }
}

// CLEAR ALL DATA
async function clearAllData() {
    const confirmed = confirm("Are you sure you want to delete all system data? This action cannot be undone.");
    if (!confirmed) return;

    const btn = document.getElementById('btn-clear-all-data');
    const msg = document.getElementById('clear-data-msg');
    btn.disabled = true;
    btn.innerText = "Clearing...";

    try {
        const res = await fetch(`${API_URL}/settings/clear-all`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' }
        });
        const data = await res.json();

        if (data.success) {
            msg.style.color = 'var(--success)';
            msg.innerText = data.message;
            setTimeout(() => location.reload(), 1500);
        } else {
            msg.style.color = 'var(--danger)';
            msg.innerText = data.error || 'Failed to clear data.';
            btn.disabled = false;
            btn.innerText = "⚠ Clear All Data";
        }
    } catch (e) {
        console.error(e);
        alert("Error clearing data.");
        btn.disabled = false;
        btn.innerText = "⚠ Clear All Data";
    }
}

// REPRINT BILL
function reprintBill() {
    const printArea = document.getElementById('print-area');
    printArea.style.display = 'block';
    window.print();
    printArea.style.display = 'none';
}

// ============================================
// SUPER ADMIN LOGIC
// ============================================

async function loadSuperDashboard() {
    const res = await fetch(`${API_URL}/super-admin/dashboard/stats`);
    const data = await res.json();
    document.getElementById('super-total-shops').innerText = data.totalShops;
    document.getElementById('super-total-users').innerText = data.totalUsers;
    document.getElementById('super-active-trials').innerText = data.activeTrials;
    document.getElementById('super-total-revenue').innerText = parseFloat(data.totalRevenue).toFixed(2);
}

async function loadSuperShops() {
    const res = await fetch(`${API_URL}/super-admin/shops`);
    const shops = await res.json();
    const tbody = document.getElementById('super-shops-table');
    tbody.innerHTML = '';
    
    shops.forEach(s => {
        const isExpired = s.expiry_date ? new Date(s.expiry_date) < new Date() : true;
        const statusHtml = isExpired 
            ? '<span class="text-danger">Expired</span>' 
            : '<span class="text-success">Active</span>';
            
        let actionsHtml = `<button class="btn btn-primary" style="padding: 4px 8px; font-size: 12px;" onclick="openEditPlanModal(${s.id}, '${s.name}')">Edit Plan</button> `;
        if (s.id !== 1) {
            actionsHtml += `<button class="btn btn-danger" style="padding: 4px 8px; font-size: 12px; background: rgba(231, 76, 60, 0.2); color: #e74c3c;" onclick="deleteShop(${s.id})">Delete</button>`;
        }
            
        tbody.innerHTML += `
            <tr>
                <td>#${s.id}</td>
                <td>${s.name}</td>
                <td>${s.email || '-'}<br><small class="text-muted">${s.phone || '-'}</small></td>
                <td>${s.plan_name || 'No Plan'}</td>
                <td>${new Date(s.expiry_date).toLocaleDateString()}</td>
                <td>${statusHtml}</td>
                <td>${actionsHtml}</td>
            </tr>
        `;
    });
    
    // Also load plans for the dropdown
    const resPlans = await fetch(`${API_URL}/super-admin/plans`);
    const plans = await resPlans.json();
    const select = document.getElementById('super-shop-plan');
    select.innerHTML = plans.map(p => `<option value="${p.id}">${p.name} ($${p.price})</option>`).join('');
}

async function handleSuperAddShop(e) {
    e.preventDefault();
    const data = {
        name: document.getElementById('super-shop-name').value,
        email: document.getElementById('super-shop-email').value,
        phone: document.getElementById('super-shop-phone').value,
        plan_id: document.getElementById('super-shop-plan').value,
        admin_username: document.getElementById('super-shop-admin-user').value,
        admin_password: document.getElementById('super-shop-admin-pass').value
    };
    
    const res = await fetch(`${API_URL}/super-admin/shops`, {
        method: 'POST', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(data)
    });
    
    if (res.ok) {
        document.getElementById('modal-super-shop').style.display='none';
        document.getElementById('form-super-shop').reset();
        loadSuperShops();
        alert('Shop registered successfully!');
    } else {
        const errorData = await res.json();
        alert(errorData.error || 'Error creating shop.');
    }
}

async function deleteShop(id) {
    if (!confirm('Are you sure you want to completely delete this shop? This will erase all their users, inventory, and sales data irreversibly.')) return;
    
    const res = await fetch(`${API_URL}/super-admin/shops/${id}`, { method: 'DELETE' });
    if (res.ok) {
        loadSuperShops();
        loadSuperDashboard();
    } else {
        const data = await res.json();
        alert(data.error || 'Failed to delete shop');
    }
}

async function openEditPlanModal(id, shopName) {
    document.getElementById('edit-plan-shopid').value = id;
    document.getElementById('edit-plan-shopname').innerText = shopName;
    document.getElementById('edit-plan-days').value = 30; // default
    
    // fetch plans for the dropdown
    const resPlans = await fetch(`${API_URL}/super-admin/plans`);
    const plans = await resPlans.json();
    const select = document.getElementById('edit-plan-select');
    select.innerHTML = plans.map(p => `<option value="${p.id}">${p.name} ($${p.price})</option>`).join('');
    
    document.getElementById('modal-super-edit-plan').style.display = 'flex';
}

async function handleSuperEditPlan(e) {
    e.preventDefault();
    const id = document.getElementById('edit-plan-shopid').value;
    const plan_id = document.getElementById('edit-plan-select').value;
    const duration_days = document.getElementById('edit-plan-days').value;
    
    const res = await fetch(`${API_URL}/super-admin/shops/${id}/plan`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ plan_id, duration_days })
    });
    
    if (res.ok) {
        alert('Plan updated successfully!');
        document.getElementById('modal-super-edit-plan').style.display = 'none';
        document.getElementById('form-super-edit-plan').reset();
        loadSuperShops();
        loadSuperDashboard();
    } else {
        const data = await res.json();
        alert(data.error || 'Failed to update plan');
    }
}

async function loadSuperUsers() {
    const res = await fetch(`${API_URL}/super-admin/users`);
    const users = await res.json();
    const tbody = document.getElementById('super-users-table');
    tbody.innerHTML = '';
    
    users.forEach(u => {
        let actions = `<button class="btn btn-primary" style="padding: 4px 8px; font-size: 12px;" onclick="openResetPasswordModal(${u.id}, '${u.username}')">Reset Password</button>`;
        tbody.innerHTML += `
            <tr>
                <td>#${u.id}</td>
                <td>${u.username}</td>
                <td><span style="background:var(--bg-surface); padding:2px 6px; border-radius:4px;">${u.role}</span></td>
                <td>${u.shop_name || 'System'}</td>
                <td>${actions}</td>
            </tr>
        `;
    });
}

function openResetPasswordModal(id, username) {
    document.getElementById('reset-pass-userid').value = id;
    document.getElementById('reset-pass-username').innerText = username;
    document.getElementById('reset-pass-input').value = '';
    document.getElementById('modal-super-reset-pass').style.display = 'flex';
}

async function handleSuperResetPassword(e) {
    e.preventDefault();
    const id = document.getElementById('reset-pass-userid').value;
    const newPassword = document.getElementById('reset-pass-input').value;
    
    const res = await fetch(`${API_URL}/super-admin/users/${id}/password`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ newPassword })
    });
    
    if (res.ok) {
        alert('Password updated successfully!');
        document.getElementById('modal-super-reset-pass').style.display = 'none';
        document.getElementById('form-super-reset-pass').reset();
    } else {
        const data = await res.json();
        alert(data.error || 'Failed to update password');
    }
}

async function openSuperAddUserModal() {
    const res = await fetch(`${API_URL}/super-admin/shops`);
    const shops = await res.json();
    const select = document.getElementById('super-user-shop');
    select.innerHTML = shops.map(s => `<option value="${s.id}">${s.name}</option>`).join('');
    document.getElementById('modal-super-user').style.display='flex';
}

async function handleSuperAddUser(e) {
    e.preventDefault();
    const data = {
        username: document.getElementById('super-user-name').value,
        password: document.getElementById('super-user-pass').value,
        role: document.getElementById('super-user-role').value,
        shop_id: document.getElementById('super-user-shop').value
    };
    const res = await fetch(`${API_URL}/super-admin/users`, {
        method: 'POST', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(data)
    });
    if (res.ok) {
        document.getElementById('modal-super-user').style.display='none';
        document.getElementById('form-super-user').reset();
        loadSuperUsers();
        alert('User created successfully!');
    } else {
        alert('Error creating user.');
    }
}
