// ============================================================
// 番茄时钟 - Background Service Worker
// 处理闹钟触发和通知，管理跨会话的计时器状态
// ============================================================

const ALARM_NAME = 'pomodoro-phase-end';
const TICK_ALARM = 'pomodoro-tick';

// 默认设置
const DEFAULT_SETTINGS = {
  focusDuration: 25,        // 专注时长（分钟）
  shortBreakDuration: 5,   // 短休息时长（分钟）
  longBreakDuration: 20,   // 长休息时长（分钟）
  longBreakInterval: 4,    // 每 N 个番茄钟后长休息
  autoStartBreaks: true,   // 自动开始休息
  autoStartFocus: false,   // 自动开始专注
  soundEnabled: false,
  soundCategory: 'rain',
  soundTrack: 'light-rain',
  soundVolume: 0.5
};

// 初始计时器状态
const DEFAULT_TIMER_STATE = {
  phase: 'idle',           // 'idle' | 'focus' | 'shortBreak' | 'longBreak'
  startTime: null,         // 阶段开始时间戳
  duration: 1500,          // 当前阶段总时长（秒）
  pausedAt: null,          // 暂停时间戳
  remainingAtPause: null,  // 暂停时剩余秒数
  pomodoroCount: 0,        // 已完成番茄钟数
  currentTaskId: null,
  pendingBreak: null       // 'short' | 'long' | null
};

// 安装/更新时初始化
chrome.runtime.onInstalled.addListener(async () => {
  const { settings } = await chrome.storage.local.get('settings');
  if (!settings) {
    await chrome.storage.local.set({ settings: DEFAULT_SETTINGS });
  }
  const { timerState } = await chrome.storage.local.get('timerState');
  if (!timerState) {
    await chrome.storage.local.set({ timerState: DEFAULT_TIMER_STATE });
  }
});

// 闹钟触发 - 阶段结束
chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === ALARM_NAME) {
    // 通过 timerAlarmTime 判断是否为过期闹钟，避免 popup 已处理过时 background 重复触发
    const { timerAlarmTime } = await chrome.storage.local.get('timerAlarmTime');
    if (timerAlarmTime && Math.abs(alarm.scheduledTime - timerAlarmTime) <= 2000) {
      await handlePhaseEnd();
    }
  } else if (alarm.name === TICK_ALARM) {
    // 每分钟 tick，用于更新徽章
    await updateBadge();
  }
});

// 处理阶段结束，切换到下一阶段
async function handlePhaseEnd() {
  const { timerState, settings } = await chrome.storage.local.get(['timerState', 'settings']);
  const ts = timerState || DEFAULT_TIMER_STATE;
  const st = settings || DEFAULT_SETTINGS;

  const now = Date.now();
  let nextPhase, nextDuration, newPomodoroCount = ts.pomodoroCount;
  let title, message;

  if (ts.phase === 'focus') {
    // 专注结束 -> 休息
    newPomodoroCount = ts.pomodoroCount + 1;

    // 更新任务番茄钟计数
    if (ts.currentTaskId) {
      await incrementTaskPomodoro(ts.currentTaskId);
    }

    // 记录统计数据
    await recordFocusSession(ts.duration, now - ts.startTime);

    // 获取今日已完成番茄数（已包含本次）
    const { stats } = await chrome.storage.local.get('stats');
    const todayData = stats && stats[getDateKey(new Date())] || { pomodoroCount: 0 };
    const todayPomodoroCount = todayData.pomodoroCount || newPomodoroCount;

    if (st.autoStartBreaks) {
      if (newPomodoroCount % st.longBreakInterval === 0) {
        nextPhase = 'longBreak';
        nextDuration = st.longBreakDuration * 60;
        title = '🍅 专注完成！长休息时间';
        message = `今日已完成 ${todayPomodoroCount} 个番茄钟，享受 ${st.longBreakDuration} 分钟长休息吧`;
      } else {
        nextPhase = 'shortBreak';
        nextDuration = st.shortBreakDuration * 60;
        title = '🍅 专注完成！休息一下';
        message = `今日已完成 ${todayPomodoroCount} 个番茄钟，休息 ${st.shortBreakDuration} 分钟`;
      }
    } else {
      const pendingBreak = (newPomodoroCount % st.longBreakInterval === 0) ? 'long' : 'short';
      const pendingDuration = pendingBreak === 'long'
        ? st.longBreakDuration * 60
        : st.shortBreakDuration * 60;
      await chrome.storage.local.set({
        timerState: {
          phase: 'idle',
          startTime: 0,
          duration: pendingDuration,
          pausedAt: 0,
          remainingAtPause: 0,
          pomodoroCount: newPomodoroCount,
          currentTaskId: ts.currentTaskId,
          pendingBreak: pendingBreak
        }
      });
      title = '🍅 专注完成！';
      message = `今日已完成 ${todayPomodoroCount} 个番茄钟，准备休息一下吧`;
      await chrome.notifications.create('phase-change-' + Date.now(), {
        type: 'basic',
        iconUrl: 'icons/icon128.png',
        title: title,
        message: message,
        priority: 2,
        requireInteraction: true
      });
      await chrome.storage.local.remove('timerAlarmTime');
      return;
    }

  } else if (ts.phase === 'shortBreak' || ts.phase === 'longBreak') {
    // 休息结束 -> 专注
    if (st.autoStartFocus) {
      nextPhase = 'focus';
      nextDuration = st.focusDuration * 60;
      title = '⏰ 休息结束！开始专注';
      message = `准备开始 ${st.focusDuration} 分钟的专注时间`;
    } else {
      // 不自动开始专注 → 更新状态为 idle，不发通知，不设闹钟
      await chrome.storage.local.set({
        timerState: {
          phase: 'idle',
          startTime: 0,
          duration: st.focusDuration * 60,
          pausedAt: 0,
          remainingAtPause: 0,
          pomodoroCount: newPomodoroCount,
          currentTaskId: ts.currentTaskId,
          pendingBreak: null
        }
      });
      title = '⏰ 休息结束';
      message = '休息时间到了，准备开始下一轮专注吧';
      await chrome.notifications.create('phase-change-' + Date.now(), {
        type: 'basic',
        iconUrl: 'icons/icon128.png',
        title: title,
        message: message,
        priority: 2,
        requireInteraction: true
      });
      await chrome.storage.local.remove('timerAlarmTime');
      return;
    }

  } else {
    return; // idle 状态，不处理
  }

  // 更新计时器状态（自动切换时）
  const newState = {
    phase: nextPhase,
    startTime: now,
    duration: nextDuration,
    pausedAt: null,
    remainingAtPause: null,
    pomodoroCount: newPomodoroCount,
    currentTaskId: ts.currentTaskId
  };

  await chrome.storage.local.set({ timerState: newState });

  // 设置下一阶段闹钟
  await startTimerAlarm(nextPhase, nextDuration);

  // 发送通知
  chrome.notifications.create('phase-change-' + now, {
    type: 'basic',
    iconUrl: 'icons/icon128.png',
    title: title,
    message: message,
    priority: 2,
    requireInteraction: true
  });

  // 更新徽章
  updateBadgeDirect(nextPhase, nextDuration);
}

// 记录专注会话到统计数据
async function recordFocusSession(plannedSeconds, actualMs) {
  const { stats } = await chrome.storage.local.get('stats');
  const today = getDateKey(new Date());
  const data = stats || {};
  if (!data[today]) {
    data[today] = { focusMinutes: 0, pomodoroCount: 0, sessions: [] };
  }
  data[today].focusMinutes += Math.round(actualMs / 60000);
  data[today].pomodoroCount += 1;
  data[today].sessions.push({
    time: new Date().toISOString(),
    plannedMin: Math.round(plannedSeconds / 60),
    actualMin: Math.round(actualMs / 60000)
  });

  // 只保留最近 90 天
  const keys = Object.keys(data).sort();
  while (keys.length > 90) {
    delete data[keys.shift()];
  }

  await chrome.storage.local.set({ stats: data });
}

// 增加任务的番茄钟计数
async function incrementTaskPomodoro(taskId) {
  const { tasks } = await chrome.storage.local.get('tasks');
  if (tasks) {
    const task = tasks.find(t => t.id === taskId);
    if (task) {
      task.pomodoroCount = (task.pomodoroCount || 0) + 1;
      await chrome.storage.local.set({ tasks });
    }
  }
}

// 获取日期键 YYYY-MM-DD
function getDateKey(date) {
  return date.toISOString().split('T')[0];
}

// 更新扩展图标徽章
function updateBadgeDirect(phase, durationSeconds) {
  const mins = Math.floor(durationSeconds / 60);
  if (phase === 'focus') {
    chrome.action.setBadgeText({ text: String(mins) });
    chrome.action.setBadgeBackgroundColor({ color: '#e74c3c' });
  } else if (phase === 'shortBreak') {
    chrome.action.setBadgeText({ text: String(mins) });
    chrome.action.setBadgeBackgroundColor({ color: '#2ecc71' });
  } else if (phase === 'longBreak') {
    chrome.action.setBadgeText({ text: String(mins) });
    chrome.action.setBadgeBackgroundColor({ color: '#3498db' });
  } else {
    chrome.action.setBadgeText({ text: '' });
  }
}

async function updateBadge() {
  const { timerState } = await chrome.storage.local.get('timerState');
  if (timerState && timerState.phase !== 'idle') {
    const elapsed = timerState.pausedAt
      ? (timerState.pausedAt - timerState.startTime) / 1000
      : (Date.now() - timerState.startTime) / 1000;
    const remaining = Math.max(0, timerState.remainingAtPause != null
      ? timerState.remainingAtPause
      : timerState.duration - elapsed);
    const mins = Math.ceil(remaining / 60);
    updateBadgeDirect(timerState.phase, mins * 60);
  } else {
    chrome.action.setBadgeText({ text: '' });
  }
}

// 监听来自 popup 的消息
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'startTimer') {
    startTimerAlarm(request.phase, request.durationSeconds).then(() => sendResponse({ ok: true }));
    return true;
  } else if (request.action === 'stopTimer') {
    stopTimerAlarm().then(() => sendResponse({ ok: true }));
    return true;
  } else if (request.action === 'cancelAlarm') {
    // popup 要自己处理阶段切换，取消闹钟避免重复
    Promise.all([
      chrome.alarms.clear(ALARM_NAME),
      chrome.storage.local.remove('timerAlarmTime')
    ]).then(() => sendResponse({ ok: true }));
    return true;
  } else if (request.action === 'getState') {
    getFullState().then(state => sendResponse(state));
    return true;
  } else if (request.action === 'soundControl') {
    controlSound(request).then(() => sendResponse({ ok: true }));
    return true;
  }
});

async function startTimerAlarm(phase, durationSeconds) {
  const now = Date.now();
  const alarmTime = now + durationSeconds * 1000;
  await chrome.alarms.create(ALARM_NAME, { when: alarmTime });
  await chrome.alarms.create(TICK_ALARM, { periodInMinutes: 1 });
  await chrome.storage.local.set({ timerAlarmTime: alarmTime });
  updateBadgeDirect(phase, durationSeconds);
}

async function stopTimerAlarm() {
  await chrome.alarms.clear(ALARM_NAME);
  await chrome.alarms.clear(TICK_ALARM);
  await chrome.storage.local.remove('timerAlarmTime');
  chrome.action.setBadgeText({ text: '' });
}

async function getFullState() {
  const { timerState, settings, tasks, stats } = await chrome.storage.local.get([
    'timerState', 'settings', 'tasks', 'stats'
  ]);
  return {
    timerState: timerState || DEFAULT_TIMER_STATE,
    settings: settings || DEFAULT_SETTINGS,
    tasks: tasks || [],
    stats: stats || {}
  };
}

// ==================== 白噪音后台播放（Offscreen Document） ====================
// popup 关闭后由常驻的 offscreen 页面继续播放，声音不中断

const OFFSCREEN_URL = 'offscreen.html';

// 缓存最近一次播放指令，供 offscreen 页面就绪后重放
let lastPlayCommand = null;
let offscreenReady = false;
async function ensureOffscreen() {
  try {
    const contexts = await chrome.runtime.getContexts({
      contextTypes: ['OFFSCREEN_DOCUMENT'],
      documentUrls: [chrome.runtime.getURL(OFFSCREEN_URL)]
    });
    if (contexts.length > 0) return;
  } catch (e) {
    // getContexts 不可用时的降级：直接尝试创建，重复创建会失败但不影响播放
  }
  try {
    await chrome.offscreen.createDocument({
      url: OFFSCREEN_URL,
      reasons: ['AUDIO_PLAYBACK'],
      justification: '在后台持续播放白噪音，popup 关闭后不中断'
    });
  } catch (e) {
    // 已存在或创建失败，忽略
  }
}

// 向 offscreen 发送播放指令
async function sendToOffscreen(msg) {
  await ensureOffscreen();
  if (msg.action === 'play') lastPlayCommand = msg;
  if (msg.action === 'stop') lastPlayCommand = null;
  try {
    chrome.runtime.sendMessage({ target: 'offscreen', ...msg });
  } catch (e) {}
}

// offscreen 页面就绪后，重放最近的播放指令（应对刚创建的时序问题）
chrome.runtime.onMessage.addListener((request) => {
  if (request.action === 'offscreenReady') {
    offscreenReady = true;
    if (lastPlayCommand) {
      setTimeout(() => {
        try {
          chrome.runtime.sendMessage({ target: 'offscreen', ...lastPlayCommand });
        } catch (e) {}
      }, 50);
    }
  }
});

// 统一的声音控制入口，供 popup 调用
// cmd: 'play' | 'stop' | 'volume' | 'switch'
async function controlSound(request) {
  const { settings } = await chrome.storage.local.get('settings');
  const s = settings || DEFAULT_SETTINGS;
  const cmd = request.cmd;

  if (cmd === 'stop') {
    await sendToOffscreen({ action: 'stop' });
    await chrome.storage.local.set({ soundPlaying: false });
  } else if (cmd === 'volume') {
    await sendToOffscreen({ action: 'volume', volume: request.volume });
  } else {
    // play / switch：构造当前选中音频的扩展内路径
    const category = request.category || s.soundCategory;
    const track = request.track || s.soundTrack;
    const src = `audios/${category}/${track}.ogg`;
    await sendToOffscreen({ action: 'play', src, volume: s.soundVolume });
    await chrome.storage.local.set({ soundPlaying: true });
  }
}

// Service Worker 启动/浏览器重启后，若之前处于播放状态则恢复后台播放
async function restoreSoundIfNeeded() {
  try {
    const { soundPlaying, settings } = await chrome.storage.local.get(['soundPlaying', 'settings']);
    if (soundPlaying) {
      const s = settings || DEFAULT_SETTINGS;
      await sendToOffscreen({
        action: 'play',
        src: `audios/${s.soundCategory}/${s.soundTrack}.ogg`,
        volume: s.soundVolume
      });
    }
  } catch (e) {}
}

chrome.runtime.onStartup.addListener(() => { restoreSoundIfNeeded(); });
restoreSoundIfNeeded();
