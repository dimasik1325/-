const { app, BrowserWindow, Menu } = require('electron');
const path = require('node:path');
app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  const win = new BrowserWindow({ width: 1440, height: 900, minWidth: 960, minHeight: 640, backgroundColor: '#10151c', title: 'Sector Strike', autoHideMenuBar: true, webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true } });
  win.loadFile(path.join(__dirname, '../dist/index.html'));
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event) => event.preventDefault());
});
app.on('window-all-closed', () => app.quit());
