// ============================================================
// 番茄时钟 - Offscreen 音频播放器
// 在常驻后台页面中用 HTML5 Audio 循环播放白噪音
// popup 关闭后依然持续播放
// ============================================================

let audioEl = null;

// 保存最近一次播放参数，供页面重载后恢复
let lastPlay = null;

function getAudio() {
  if (!audioEl) {
    audioEl = new Audio();
    audioEl.loop = true;
    audioEl.preload = 'auto';
  }
  return audioEl;
}

// 接收来自 background 的播放指令（只处理 target === 'offscreen' 的消息）
chrome.runtime.onMessage.addListener((msg) => {
  if (!msg || msg.target !== 'offscreen') return;

  const audio = getAudio();
  if (msg.action === 'play') {
    lastPlay = { src: msg.src, volume: msg.volume };
    audio.src = chrome.runtime.getURL(msg.src);
    audio.volume = typeof msg.volume === 'number' ? msg.volume : 0.5;
    try {
      const p = audio.play();
      if (p && p.catch) p.catch(() => {});
    } catch (e) {}
  } else if (msg.action === 'stop') {
    lastPlay = null;
    audio.pause();
    audio.currentTime = 0;
  } else if (msg.action === 'volume') {
    if (typeof msg.volume === 'number') audio.volume = msg.volume;
  }
});

// 页面就绪后通知 background，并恢复上次的播放（应对页面被重建）
try {
  chrome.runtime.sendMessage({ action: 'offscreenReady' });
} catch (e) {}

// 页面可能被 Chrome 重建，重建后自动恢复正在播放的音频
async function restoreLastPlay() {
  try {
    const { soundPlaying, settings } = await chrome.storage.local.get(['soundPlaying', 'settings']);
    if (soundPlaying && settings) {
      const src = `audios/${settings.soundCategory}/${settings.soundTrack}.ogg`;
      const audio = getAudio();
      lastPlay = { src, volume: settings.soundVolume };
      audio.src = chrome.runtime.getURL(src);
      audio.volume = settings.soundVolume;
      const p = audio.play();
      if (p && p.catch) p.catch(() => {});
    }
  } catch (e) {}
}
restoreLastPlay();
