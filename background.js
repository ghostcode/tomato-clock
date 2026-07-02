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
  soundType: 'rain',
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
  currentTaskId: null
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
    await handlePhaseEnd();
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
    if (newPomodoroCount % st.longBreakInterval === 0) {
      nextPhase = 'longBreak';
      nextDuration = st.longBreakDuration * 60;
      title = '🍅 专注完成！长休息时间';
      message = `已完成 ${newPomodoroCount} 个番茄钟，享受 ${st.longBreakDuration} 分钟长休息吧`;
    } else {
      nextPhase = 'shortBreak';
      nextDuration = st.shortBreakDuration * 60;
      title = '🍅 专注完成！休息一下';
      message = `已完成 ${newPomodoroCount} 个番茄钟，休息 ${st.shortBreakDuration} 分钟`;
    }

    // 更新任务番茄钟计数
    if (ts.currentTaskId) {
      await incrementTaskPomodoro(ts.currentTaskId);
    }

    // 记录统计数据
    await recordFocusSession(ts.duration, now - ts.startTime);

  } else if (ts.phase === 'shortBreak' || ts.phase === 'longBreak') {
    // 休息结束 -> 专注
    nextPhase = 'focus';
    nextDuration = st.focusDuration * 60;
    title = '⏰ 休息结束！开始专注';
    message = `准备开始 ${st.focusDuration} 分钟的专注时间`;

  } else {
    return; // idle 状态，不处理
  }

  // 更新计时器状态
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
  await chrome.alarms.create(ALARM_NAME, { when: now + nextDuration * 1000 });

  // 每分钟 tick
  await chrome.alarms.create(TICK_ALARM, { periodInMinutes: 1 });

  // 发送通知
  chrome.notifications.create('phase-change', {
    type: 'basic',
    iconUrl: 'icons/icon128.png',
    title: title,
    message: message,
    priority: 1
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
  } else if (request.action === 'getState') {
    getFullState().then(state => sendResponse(state));
    return true;
  }
});

async function startTimerAlarm(phase, durationSeconds) {
  const now = Date.now();
  await chrome.alarms.create(ALARM_NAME, { when: now + durationSeconds * 1000 });
  await chrome.alarms.create(TICK_ALARM, { periodInMinutes: 1 });
  updateBadgeDirect(phase, durationSeconds);
}

async function stopTimerAlarm() {
  await chrome.alarms.clear(ALARM_NAME);
  await chrome.alarms.clear(TICK_ALARM);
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
