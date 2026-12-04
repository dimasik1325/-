const { app, BrowserWindow, Menu } = require('electron');
const path = require('node:path');
const smoke = process.argv.includes('--smoke-test');
if (smoke) {
  app.commandLine.appendSwitch('use-angle', 'swiftshader');
  app.commandLine.appendSwitch('enable-unsafe-swiftshader');
}
app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  const win = new BrowserWindow({ width: 1440, height: 900, minWidth: 960, minHeight: 640, backgroundColor: '#10151c', title: 'Sector Strike', show: !smoke, autoHideMenuBar: true, webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true } });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  const loaded = win.loadFile(path.join(__dirname, '../dist/index.html'), smoke ? { query: { test: '1' } } : undefined);
  if (smoke) {
    const timeout = setTimeout(() => { console.error('Desktop smoke test timed out'); app.exit(1); }, 60000);
    loaded.then(() => win.webContents.executeJavaScript(`(async () => {
      if (!window.sectorTest) throw new Error('Test harness unavailable');
      await window.sectorTest.start();
      window.sectorTest.tick(.016);
      const state = window.sectorTest.snapshot();
      if (state.state !== 'playing' || !state.modelsLoaded || state.importedBots !== 5 || state.importedWeapons !== 3)
        throw new Error('Unexpected game state: ' + JSON.stringify(state));
      window.sectorTest.shoot();
      window.sectorTest.reload();
      window.sectorTest.tick(2.5);
      if (window.sectorTest.snapshot().ammo !== 30) throw new Error('Reload failed');
      return state;
    })()`)).then(result => {
      console.log('Desktop smoke test passed:', JSON.stringify(result)); clearTimeout(timeout); app.exit(0);
    }).catch(error => { console.error('Desktop smoke test failed:', error); clearTimeout(timeout); app.exit(1); });
  } else loaded.catch(error => console.error('Unable to load game:', error));
});
app.on('window-all-closed', () => app.quit());
