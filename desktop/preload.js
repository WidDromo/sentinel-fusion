'use strict';
const { contextBridge, ipcRenderer } = require('electron');
// Superficie mínima expuesta al renderer: elegir carpeta, guardar ProofPack y escuchar refrescos de la bandeja.
contextBridge.exposeInMainWorld('sentinelDesktop', {
  isDesktop: true,
  pickFolder: () => ipcRenderer.invoke('sentinel:choose-folder'),
  saveProof: data => ipcRenderer.invoke('sentinel:save-proof', data),
  onRefresh: callback => { ipcRenderer.removeAllListeners('sentinel-refresh'); ipcRenderer.on('sentinel-refresh', () => callback()); }
});
