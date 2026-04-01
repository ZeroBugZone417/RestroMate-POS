const { app, BrowserWindow } = require('electron');
const path = require('path');

// Require the Express server module
const startServer = require('./server/server.js');

let mainWindow;

async function createWindow() {
  // Start the Express backend on an available port (or fixed port 3456)
  const PORT = 3456;
  try {
    await startServer(PORT);
    console.log(`[Electron] Local server started on port ${PORT}`);
  } catch (error) {
    console.error(`[Electron] Failed to start local server:`, error);
    app.quit();
    return;
  }

  // Create the browser window.
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 1024,
    minHeight: 768,
    title: 'RestroMate POS',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true
    },
    autoHideMenuBar: true
  });

  // Load the app via the local Express server
  mainWindow.loadURL(`http://localhost:${PORT}`);

  mainWindow.on('closed', function () {
    mainWindow = null;
  });
}

app.whenReady().then(createWindow);

// Quit when all windows are closed, except on macOS. There, it's common
// for applications and their menu bar to stay active until the user quits
// explicitly with Cmd + Q.
app.on('window-all-closed', function () {
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', function () {
  if (mainWindow === null) createWindow();
});
