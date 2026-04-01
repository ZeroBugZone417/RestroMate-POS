# RestroMate POS

**RestroMate POS** is a comprehensive Restaurant Management System designed to handle point-of-sale activities, inventory management, user administration, and billing efficiently. Built as a cross-platform desktop application using Electron, it offers a seamless and powerful interface for restaurant owners and staff.

---

## 🚀 Features

- **Point of Sale (POS):** Fast and intuitive billing interface with real-time cart updates.
- **Inventory Management:** Effortlessly add, edit, and manage food categories and items.
- **User Management:** Super Admin capabilities for provisioning shops, managing roles, and controlling user access.
- **Dynamic Invoices:** Auto-generated structured invoices with customizable prefixes and numbers.
- **Receipt Printing & Export:** Option to preview and download bills as JPG files.
- **System Settings Dashboard:** Manage shop details, logo, receipt sizes, and perform database backups and restores.
- **Multi-Tenant Ready:** Architecture handles different shops with automatic admin credential provisioning.

---

## 🛠️ Technology Stack

- **Frontend:** HTML5, Vanilla CSS, JavaScript (Vanilla)
- **Backend:** Node.js, Express.js
- **Database:** SQLite3
- **Desktop Framework:** Electron
- **Other Dependencies:** bcryptjs (password hashing), multer (file uploads), cors, express-session

---

## 📂 Project Structure

```text
RestroMate-POS/
├── main.js               # Electron main process entry point
├── package.json          # Project metadata and dependencies
├── server/               # Backend Express Server
│   ├── server.js         # API Routes and server configuration
│   └── db.js             # SQLite Database connection and models
└── public/               # Frontend Assets & Views
    ├── index.html        # Main POS application view
    ├── css/              # Stylesheets (style.css, etc.)
    └── js/               # Frontend JavaScript logic (app.js, etc.)
```

---

## ⚙️ Installation & Setup

### Prerequisites
- [Node.js](https://nodejs.org/) (v16 or higher recommended)
- npm (comes with Node.js)

### 1. Clone or Download the Repository

Navigate to the project directory in your terminal:
```bash
cd RestroMate-POS
```

### 2. Install Dependencies
```bash
npm install
```

### 3. Running the Application

To run the full Electron desktop application:
```bash
npm start
```

*(Optional) To run only the backend developer server:*
```bash
npm run dev-server
```

### 4. Building the Application

To package the application for your current operating system (without producing a final setup installer):
```bash
npm run pack
```

To build distributable installers (e.g., `.exe` for Windows as configured via NSIS):
```bash
npm run dist
```

---

## 👤 Author

**Dineth Sudarshana** 

---

## 📄 License

This project is licensed under the **ISC License**.
git remote add origin https://github.com/ZeroBugZone417/restromate-pos.git
git branch -M main
git push -u origin main
