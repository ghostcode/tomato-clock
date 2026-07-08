// ============================================================
// 番茄时钟 - Popup Logic
// 计时器、任务管理、白噪音、统计图表、设置
// ============================================================

// ==================== 全局状态 ====================
let timerState = {
  phase: 'idle', startTime: null, duration: 1500,
  pausedAt: null, remainingAtPause: null,
  pomodoroCount: 0, currentTaskId: null,
  pendingBreak: null  // 'short' | 'long' | null — 专注完成后等待手动开始休息
};

let settings = {
  focusDuration: 25, shortBreakDuration: 5, longBreakDuration: 20,
  longBreakInterval: 4, autoStartBreaks: true, autoStartFocus: false,
  soundEnabled: false, soundType: 'rain', soundVolume: 0.5
};

let tasks = [];
let stats = {};
let timerInterval = null;
let currentTab = 'timer';

// 声音引擎
let audioCtx = null;
let soundNodes = null;
let soundGain = null;
let isSoundPlaying = false;

// ==================== 初始化 ====================
document.addEventListener('DOMContentLoaded', async () => {
  await loadState();
  setupNavigation();
  setupTimerControls();
  setupTasks();
  setupSettings();
  setupSound();
  renderAll();
  startTicking();
});

// 从 storage 加载状态
async function loadState() {
  const result = await chrome.storage.local.get(['timerState', 'settings', 'tasks', 'stats']);
  if (result.timerState) timerState = result.timerState;
  if (result.settings) settings = { ...settings, ...result.settings };
  if (result.tasks) tasks = result.tasks;
  if (result.stats) stats = result.stats;
}

// 保存状态到 storage
async function saveState(keys = {}) {
  const toSave = {};
  if (keys.timerState) toSave.timerState = timerState;
  if (keys.settings) toSave.settings = settings;
  if (keys.tasks) toSave.tasks = tasks;
  if (keys.stats) toSave.stats = stats;
  if (Object.keys(toSave).length > 0) {
    await chrome.storage.local.set(toSave);
  }
}

// ==================== 标签页导航 ====================
function setupNavigation() {
  document.querySelectorAll('.tab').forEach(tab => {
    tab.addEventListener('click', () => {
      const tabName = tab.dataset.tab;
      switchTab(tabName);
    });
  });
}

function switchTab(name) {
  currentTab = name;
  document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
  document.querySelector(`.tab[data-tab="${name}"]`).classList.add('active');
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  document.getElementById(`page-${name}`).classList.add('active');

  if (name === 'stats') renderStats();
  if (name === 'tasks') renderTasks();
}

// ==================== 计时器核心逻辑 ====================
function setupTimerControls() {
  document.getElementById('btnStart').addEventListener('click', () => startFocus());
  document.getElementById('btnPause').addEventListener('click', () => togglePause());
  document.getElementById('btnReset').addEventListener('click', () => resetTimer());
  document.getElementById('btnSkip').addEventListener('click', () => skipPhase());
}

// 获取当前剩余秒数
function getRemainingSeconds() {
  if (timerState.phase === 'idle') return timerState.duration;
  if (timerState.pausedAt && timerState.remainingAtPause != null) {
    return timerState.remainingAtPause;
  }
  const elapsed = (Date.now() - timerState.startTime) / 1000;
  return Math.max(0, timerState.duration - elapsed);
}

// 开始专注 或 手动开始休息
function startFocus() {
  if (timerState.phase !== 'idle') return;

  if (timerState.pendingBreak) {
    // 手动开始休息
    if (timerState.pendingBreak === 'long') {
      timerState.phase = 'longBreak';
      timerState.duration = settings.longBreakDuration * 60;
    } else {
      timerState.phase = 'shortBreak';
      timerState.duration = settings.shortBreakDuration * 60;
    }
    timerState.pendingBreak = null;
  } else {
    // 正常开始专注
    const selectedTaskId = document.getElementById('taskSelect').value;
    timerState.phase = 'focus';
    timerState.duration = settings.focusDuration * 60;
    timerState.currentTaskId = selectedTaskId || null;
  }
  timerState.startTime = Date.now();
  timerState.pausedAt = null;
  timerState.remainingAtPause = null;

  saveState({ timerState: true });
  chrome.runtime.sendMessage({ action: 'startTimer', phase: timerState.phase, durationSeconds: timerState.duration });

  updateTimerUI();
  if (settings.soundEnabled) startSound();
}

// 暂停/继续
function togglePause() {
  if (timerState.phase === 'idle') return;

  if (timerState.pausedAt) {
    // 继续
    const pausedDuration = (Date.now() - timerState.pausedAt) / 1000;
    timerState.startTime += pausedDuration * 1000; // 调整开始时间
    timerState.pausedAt = null;
    timerState.remainingAtPause = null;
  } else {
    // 暂停
    timerState.pausedAt = Date.now();
    timerState.remainingAtPause = getRemainingSeconds();
  }

  saveState({ timerState: true });
  updateTimerUI();
  if (timerState.pausedAt && isSoundPlaying) stopSound();
  if (!timerState.pausedAt && settings.soundEnabled) startSound();
}

// 重置计时器
function resetTimer() {
  stopSound();
  timerState.phase = 'idle';
  timerState.startTime = null;
  timerState.duration = settings.focusDuration * 60;
  timerState.pausedAt = null;
  timerState.remainingAtPause = null;
  timerState.currentTaskId = null;
  timerState.pendingBreak = null;

  saveState({ timerState: true });
  chrome.runtime.sendMessage({ action: 'stopTimer' });
  updateTimerUI();
}

// 跳过当前阶段
function skipPhase() {
  stopSound();
  handlePhaseEnd();
}

// 阶段结束，切换到下一阶段
async function handlePhaseEnd() {
  const now = Date.now();
  const prevPhase = timerState.phase;

  // 先取消 background 闹钟，防止重复处理
  await chrome.runtime.sendMessage({ action: 'cancelAlarm' });

  // 播放提示音（无论哪端处理，弹窗端都要发声）
  playPhaseEndSound(prevPhase);

  // 如果 await 期间 background 已抢先处理并更新了 phase，则跳过重复通知与状态切换
  if (timerState.phase !== prevPhase) {
    updateTimerUI();
    return;
  }

  // 弹出 Chrome 通知
  showPhaseNotification(prevPhase);

  if (prevPhase === 'focus') {
    // 专注结束 → 进入休息
    timerState.pomodoroCount++;
    // 更新任务番茄数
    if (timerState.currentTaskId) {
      const task = tasks.find(t => t.id === timerState.currentTaskId);
      if (task) {
        task.pomodoroCount = (task.pomodoroCount || 0) + 1;
        saveState({ tasks: true });
      }
    }
    // 记录今日统计
    recordTodayStats(timerState.duration);

    if (settings.autoStartBreaks) {
      timerState.pendingBreak = null;
      if (timerState.pomodoroCount % settings.longBreakInterval === 0) {
        timerState.phase = 'longBreak';
        timerState.duration = settings.longBreakDuration * 60;
      } else {
        timerState.phase = 'shortBreak';
        timerState.duration = settings.shortBreakDuration * 60;
      }
    } else {
      timerState.phase = 'idle';
      // 标记待开始的休息类型，并预填休息时长
      if (timerState.pomodoroCount % settings.longBreakInterval === 0) {
        timerState.pendingBreak = 'long';
        timerState.duration = settings.longBreakDuration * 60;
      } else {
        timerState.pendingBreak = 'short';
        timerState.duration = settings.shortBreakDuration * 60;
      }
    }

  } else {
    // 休息结束 → 进入专注
    timerState.pendingBreak = null;
    if (settings.autoStartFocus) {
      timerState.phase = 'focus';
      timerState.duration = settings.focusDuration * 60;
    } else {
      timerState.phase = 'idle';
      timerState.duration = settings.focusDuration * 60;
    }
  }

  timerState.startTime = now;
  timerState.pausedAt = null;
  timerState.remainingAtPause = null;

  await saveState({ timerState: true, tasks: true, stats: true });
  if (timerState.phase !== 'idle') {
    chrome.runtime.sendMessage({ action: 'startTimer', phase: timerState.phase, durationSeconds: timerState.duration });
  } else {
    chrome.runtime.sendMessage({ action: 'stopTimer' });
  }

  updateTimerUI();
  if (settings.soundEnabled && timerState.phase !== 'idle') startSound();
}

// 记录今日统计数据
function recordTodayStats(plannedSeconds) {
  const today = getDateKey();
  if (!stats[today]) {
    stats[today] = { focusMinutes: 0, pomodoroCount: 0, sessions: [] };
  }
  stats[today].focusMinutes += Math.round(plannedSeconds / 60);
  stats[today].pomodoroCount += 1;
}

function getDateKey(date = new Date()) {
  return date.toISOString().split('T')[0];
}

// ==================== 计时器 UI 更新 ====================
function renderAll() {
  updateTimerUI();
  updateTaskSelect();
  if (currentTab === 'stats') renderStats();
  if (currentTab === 'tasks') renderTasks();
  renderSettings();
}

function startTicking() {
  if (timerInterval) clearInterval(timerInterval);
  timerInterval = setInterval(() => {
    if (timerState.phase !== 'idle') {
      updateTimerDisplay();
    }
  }, 200);
}

function updateTimerUI() {
  const isRunning = timerState.phase !== 'idle' && !timerState.pausedAt;
  const isPaused = timerState.phase !== 'idle' && !!timerState.pausedAt;

  // 按钮状态
  const btnStart = document.getElementById('btnStart');
  btnStart.style.display = timerState.phase === 'idle' ? '' : 'none';
  btnStart.textContent = timerState.pendingBreak ? '开始休息' : '开始专注';
  btnStart.className = timerState.pendingBreak
    ? 'btn btn-break btn-lg' : 'btn btn-primary btn-lg';
  document.getElementById('btnPause').style.display = timerState.phase !== 'idle' ? '' : 'none';
  document.getElementById('btnSkip').style.display = timerState.phase !== 'idle' ? '' : 'none';

  document.getElementById('btnPause').textContent = isPaused ? '继续' : '暂停';
  document.getElementById('btnPause').className = isRunning
    ? 'btn btn-secondary' : 'btn btn-primary';

  // 计时器容器动画
  const container = document.querySelector('.timer-ring-container');
  container.classList.toggle('timer-running', isRunning);

  // 阶段标签
  const phaseLabel = document.getElementById('phaseLabel');
  const phaseLabels = {
    'idle': '准备开始',
    'focus': '专注中',
    'shortBreak': '休息一下',
    'longBreak': '长休息'
  };
  if (timerState.phase === 'idle' && timerState.pendingBreak) {
    phaseLabel.textContent = '专注完成，休息一下吧';
  } else {
    phaseLabel.textContent = phaseLabels[timerState.phase] || '准备开始';
  }
  phaseLabel.className = '';
  if (timerState.phase === 'focus') phaseLabel.className = 'focus';
  if (timerState.phase === 'shortBreak') phaseLabel.className = 'break';
  if (timerState.phase === 'longBreak') phaseLabel.className = 'longbreak';

  // 进度环颜色
  const ring = document.getElementById('ringProgress');
  ring.classList.remove('focus', 'break', 'longbreak');
  if (timerState.phase === 'focus') ring.classList.add('focus');
  if (timerState.phase === 'shortBreak') ring.classList.add('break');
  if (timerState.phase === 'longBreak') ring.classList.add('longbreak');

  // 番茄钟计数点
  renderPomodoroDots();

  // 当前任务
  updateTaskDisplay();

  // 时间显示
  updateTimerDisplay();
}

let ringReady = false;
let transitionInProgress = false;

function updateTimerDisplay() {
  const remaining = getRemainingSeconds();
  const mins = Math.floor(remaining / 60);
  const secs = Math.floor(remaining % 60);
  document.getElementById('timerTime').textContent =
    `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

  // 进度环
  const total = timerState.duration;
  const progress = total > 0 ? 1 - (remaining / total) : 0;
  const circumference = 2 * Math.PI * 90; // r=90
  const offset = circumference * (1 - progress);
  const ring = document.getElementById('ringProgress');
  ring.style.strokeDasharray = circumference;
  ring.style.strokeDashoffset = offset;

  // 首次渲染完成后启用平滑过渡动画
  if (!ringReady) {
    ringReady = true;
    requestAnimationFrame(() => {
      ring.classList.add('animated');
    });
  }

  // 检查阶段是否结束（加锁防止 200ms 间隔重复触发）
  if (remaining <= 0 && timerState.phase !== 'idle' && !timerState.pausedAt && !transitionInProgress) {
    transitionInProgress = true;
    handlePhaseEnd().finally(() => { transitionInProgress = false; });
  }
}

function renderPomodoroDots() {
  const container = document.getElementById('pomodoroDots');
  const currentCycle = Math.floor(timerState.pomodoroCount / settings.longBreakInterval);
  const posInCycle = timerState.pomodoroCount % settings.longBreakInterval;

  let html = '';
  for (let i = 0; i < settings.longBreakInterval; i++) {
    let cls = 'pomodoro-dot';
    if (i < posInCycle) cls += ' done';
    if (i === posInCycle && timerState.phase === 'focus') cls += ' current';
    html += `<span class="${cls}"></span>`;
  }
  container.innerHTML = html;
}

function updateTaskDisplay() {
  const el = document.getElementById('timerTask');
  // 休息阶段或待休息时隐藏任务提示
  if (timerState.phase === 'shortBreak' || timerState.phase === 'longBreak' || timerState.pendingBreak) {
    el.textContent = '';
    el.style.display = 'none';
    return;
  }
  el.style.display = '';
  if (timerState.currentTaskId) {
    const task = tasks.find(t => t.id === timerState.currentTaskId);
    el.textContent = task ? `📌 ${task.title}` : '选择任务开始专注';
  } else {
    el.textContent = timerState.phase === 'focus' ? '自由专注' : '选择任务开始专注';
  }
}

// ==================== 任务管理 ====================
function setupTasks() {
  document.getElementById('btnAddTask').addEventListener('click', addTask);
  document.getElementById('taskInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') addTask();
  });
  document.getElementById('btnClearDone').addEventListener('click', clearDoneTasks);
  document.getElementById('taskSelect').addEventListener('change', (e) => {
    timerState.currentTaskId = e.target.value || null;
    saveState({ timerState: true });
    updateTaskDisplay();
  });
}

function addTask() {
  const input = document.getElementById('taskInput');
  const title = input.value.trim();
  if (!title) return;

  const task = {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    title: title,
    completed: false,
    pomodoroCount: 0,
    createdAt: new Date().toISOString()
  };

  tasks.unshift(task);
  input.value = '';
  saveState({ tasks: true });
  updateTaskSelect();
  renderTasks();
}

function toggleTask(taskId) {
  const task = tasks.find(t => t.id === taskId);
  if (task) {
    task.completed = !task.completed;
    if (task.completed) task.completedAt = new Date().toISOString();
    else delete task.completedAt;
    saveState({ tasks: true });
    updateTaskSelect();
    renderTasks();
  }
}

function deleteTask(taskId) {
  tasks = tasks.filter(t => t.id !== taskId);
  if (timerState.currentTaskId === taskId) {
    timerState.currentTaskId = null;
    saveState({ timerState: true });
  }
  saveState({ tasks: true });
  updateTaskSelect();
  renderTasks();
}

function clearDoneTasks() {
  tasks = tasks.filter(t => !t.completed);
  saveState({ tasks: true });
  updateTaskSelect();
  renderTasks();
}

function renderTasks() {
  const container = document.getElementById('taskList');
  const statsRow = document.getElementById('taskStatsRow');

  if (tasks.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" opacity="0.3">
          <path d="M9 11l3 3L22 4"/>
          <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>
        </svg>
        <p>暂无任务，添加一个吧</p>
      </div>`;
    statsRow.style.display = 'none';
    return;
  }

  const activeTasks = tasks.filter(t => !t.completed);
  const doneTasks = tasks.filter(t => t.completed);

  let html = '';
  // 活跃任务
  activeTasks.forEach(task => {
    html += createTaskItemHTML(task);
  });
  // 已完成任务
  if (doneTasks.length > 0) {
    html += `<div style="padding:8px 0;font-size:11px;color:var(--text-muted);margin-top:4px;">已完成 (${doneTasks.length})</div>`;
    doneTasks.forEach(task => {
      html += createTaskItemHTML(task);
    });
  }

  container.innerHTML = html;

  // 绑定事件
  container.querySelectorAll('.task-checkbox').forEach(cb => {
    cb.addEventListener('click', () => toggleTask(cb.dataset.taskId));
  });
  container.querySelectorAll('.task-delete').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      deleteTask(btn.dataset.taskId);
    });
  });

  // 统计
  document.getElementById('taskCompletedCount').textContent = doneTasks.length;
  document.getElementById('taskTotalCount').textContent = tasks.length;
  statsRow.style.display = '';
}

function createTaskItemHTML(task) {
  const pomoText = task.pomodoroCount > 0 ? `${task.pomodoroCount} 🍅` : '';
  return `
    <div class="task-item ${task.completed ? 'completed' : ''}">
      <div class="task-checkbox ${task.completed ? 'checked' : ''}" data-task-id="${task.id}"></div>
      <div class="task-content">
        <div class="task-title">${escapeHtml(task.title)}</div>
        ${pomoText ? `<div class="task-meta">${pomoText}</div>` : ''}
      </div>
      <button class="task-delete" data-task-id="${task.id}" title="删除">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
        </svg>
      </button>
    </div>`;
}

function updateTaskSelect() {
  const select = document.getElementById('taskSelect');
  const activeTasks = tasks.filter(t => !t.completed);
  let html = '<option value="">-- 选择任务 --</option>';
  activeTasks.forEach(task => {
    const selected = timerState.currentTaskId === task.id ? 'selected' : '';
    html += `<option value="${task.id}" ${selected}>${escapeHtml(task.title)}</option>`;
  });
  select.innerHTML = html;
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

// ==================== 统计图表 ====================
function renderStats() {
  // 计算统计数据
  const today = getDateKey();
  const todayData = stats[today] || { focusMinutes: 0, pomodoroCount: 0 };

  document.getElementById('statTodayMinutes').textContent = todayData.focusMinutes;
  document.getElementById('statTodayPomodoros').textContent = todayData.pomodoroCount;

  // 本周
  const weekMinutes = getWeekStats();
  document.getElementById('statWeekMinutes').textContent = weekMinutes;

  // 总计
  let totalPoms = 0;
  Object.values(stats).forEach(d => { totalPoms += (d.pomodoroCount || 0); });
  document.getElementById('statTotalPomodoros').textContent = totalPoms;

  // 7天图表
  renderWeeklyChart();
}

function getWeekStats() {
  let total = 0;
  const now = new Date();
  for (let i = 0; i < 7; i++) {
    const d = new Date(now);
    d.setDate(d.getDate() - i);
    const key = getDateKey(d);
    if (stats[key]) total += (stats[key].focusMinutes || 0);
  }
  return total;
}

function renderWeeklyChart() {
  const container = document.getElementById('chartWeekly');
  const now = new Date();
  const days = [];
  const values = [];
  let maxVal = 0;

  for (let i = 6; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(d.getDate() - i);
    const key = getDateKey(d);
    const val = stats[key] ? (stats[key].focusMinutes || 0) : 0;
    days.push(getDayLabel(d, i === 0));
    values.push(val);
    if (val > maxVal) maxVal = val;
  }

  if (maxVal === 0) {
    container.innerHTML = '<div class="empty-state"><p>开始你的第一个番茄钟吧</p></div>';
    return;
  }

  const maxHeight = 100;
  let html = '<div class="chart-bars">';
  for (let i = 0; i < 7; i++) {
    const height = maxVal > 0 ? (values[i] / maxVal) * maxHeight : 0;
    const todayClass = i === 6 ? ' style="background: var(--green)"' : '';
    html += `
      <div class="chart-bar-wrap">
        <span class="chart-value">${values[i]}</span>
        <div class="chart-bar" style="height:${Math.max(height, 2)}px"${todayClass}></div>
        <span class="chart-bar-label">${days[i]}</span>
      </div>`;
  }
  html += '</div>';
  container.innerHTML = html;
}

function getDayLabel(date, isToday) {
  if (isToday) return '今天';
  const days = ['日', '一', '二', '三', '四', '五', '六'];
  return `周${days[date.getDay()]}`;
}

// ==================== 声音引擎 (Web Audio API) ====================
function setupSound() {
  document.getElementById('btnSound').addEventListener('click', () => {
    if (isSoundPlaying) {
      stopSound();
    } else {
      startSound();
    }
  });
}

async function initAudio() {
  if (!audioCtx) {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  }
  if (audioCtx.state === 'suspended') {
    await audioCtx.resume();
  }
}

function startSound() {
  if (!settings.soundEnabled || isSoundPlaying) return;
  initAudio().then(() => {
    createSoundNodes();
    document.getElementById('btnSound').classList.add('active');
    isSoundPlaying = true;
  });
}

function stopSound() {
  if (soundNodes) {
    try { soundNodes.disconnect(); } catch(e) {}
    soundNodes = null;
  }
  if (soundGain) {
    try { soundGain.disconnect(); } catch(e) {}
    soundGain = null;
  }
  document.getElementById('btnSound').classList.remove('active');
  isSoundPlaying = false;
}

// 阶段结束提示音 — 三声清脆的钟声
function playPhaseEndSound(prevPhase) {
  initAudio().then(() => {
    const now = audioCtx.currentTime;
    const notes = prevPhase === 'focus'
      ? [523.25, 659.25, 783.99]  // C5-E5-G5 完成专注，上升音
      : [783.99, 659.25, 523.25]; // G5-E5-C5 休息结束，下降音

    notes.forEach((freq, i) => {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;

      const t = now + i * 0.18;
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(0.3, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.5);

      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(t);
      osc.stop(t + 0.5);
    });
  });
}

// 阶段结束通知
function showPhaseNotification(prevPhase) {
  let title, message;
  if (prevPhase === 'focus') {
    const today = getDateKey();
    const todayCount = (stats[today] && stats[today].pomodoroCount) || 0;
    const count = todayCount + 1;
    if (count % settings.longBreakInterval === 0) {
      title = '🍅 专注完成！长休息时间';
      message = `今日已完成 ${count} 个番茄钟，享受 ${settings.longBreakDuration} 分钟长休息吧`;
    } else {
      title = '🍅 专注完成！休息一下';
      message = `今日已完成 ${count} 个番茄钟，休息 ${settings.shortBreakDuration} 分钟`;
    }
  } else {
    title = '⏰ 休息结束！开始专注';
    message = `准备开始 ${settings.focusDuration} 分钟的专注时间`;
  }

  chrome.notifications.create('phase-change-' + Date.now(), {
    type: 'basic',
    iconUrl: 'icons/icon128.png',
    title: title,
    message: message,
    priority: 2,
    requireInteraction: true
  });
}

function createSoundNodes() {
  if (!audioCtx) return;

  stopSound();

  soundGain = audioCtx.createGain();
  soundGain.gain.value = settings.soundVolume * 0.5;
  soundGain.connect(audioCtx.destination);

  const type = settings.soundType;
  switch (type) {
    case 'rain': soundNodes = createRainSound(); break;
    case 'cafe': soundNodes = createCafeSound(); break;
    case 'whitenoise': soundNodes = createWhiteNoise(); break;
    case 'pinknoise': soundNodes = createPinkNoise(); break;
    case 'ocean': soundNodes = createOceanSound(); break;
    case 'fire': soundNodes = createFireSound(); break;
    case 'forest': soundNodes = createForestSound(); break;
    case 'brownnoise': soundNodes = createBrownNoise(); break;
    default: soundNodes = createRainSound();
  }

  if (soundNodes) {
    soundNodes.connect(soundGain);
  }
}

// --- 白噪音生成器 ---
function createNoiseBuffer(duration = 2, filterFn = null) {
  const sampleRate = audioCtx.sampleRate;
  const length = sampleRate * duration;
  const buffer = audioCtx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);

  // 用两个随机源做平滑
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    if (filterFn) {
      data[i] = filterFn(white, i / sampleRate);
    } else {
      data[i] = white * 0.15;
    }
  }
  return buffer;
}

function createNoiseSource(type) {
  const bufferSize = 2 * audioCtx.sampleRate;
  const buffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
  const data = buffer.getChannelData(0);

  // 白噪音基础
  for (let i = 0; i < bufferSize; i++) {
    data[i] = Math.random() * 2 - 1;
  }

  if (type === 'pink' || type === 'brown') {
    // Paul Kellet's refined method for pink/brown noise
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = data[i];
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      const pink = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
      b6 = white * 0.115926;
      data[i] = pink;

      if (type === 'brown') {
        // 进一步低通滤波
        data[i] = (data[i] + (i > 0 ? data[i-1] : 0)) * 0.5;
      }
    }
  }

  const source = audioCtx.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  return source;
}

function createWhiteNoise() {
  const source = createNoiseSource('white');
  const gain = audioCtx.createGain();
  gain.gain.value = 0.12;
  source.connect(gain);
  source.start();
  return gain;
}

function createPinkNoise() {
  const source = createNoiseSource('pink');
  const gain = audioCtx.createGain();
  gain.gain.value = 0.15;
  source.connect(gain);
  source.start();
  return gain;
}

function createBrownNoise() {
  const source = createNoiseSource('brown');
  const gain = audioCtx.createGain();
  gain.gain.value = 0.18;
  source.connect(gain);
  source.start();
  return gain;
}

function createRainSound() {
  // 底层：粉红噪音模拟持续的雨声
  const pinkSource = createNoiseSource('pink');
  const pinkGain = audioCtx.createGain();
  pinkGain.gain.value = 0.12;

  // 高频层：白噪音通过带通滤波器模拟雨滴
  const whiteSource = createNoiseSource('white');
  const bpFilter = audioCtx.createBiquadFilter();
  bpFilter.type = 'bandpass';
  bpFilter.frequency.value = 3000;
  bpFilter.Q.value = 0.5;
  const whiteGain = audioCtx.createGain();
  whiteGain.gain.value = 0.06;

  // 低频调制模拟雨的强弱变化
  const lfo = audioCtx.createOscillator();
  lfo.type = 'sine';
  lfo.frequency.value = 0.15;
  const lfoGain = audioCtx.createGain();
  lfoGain.gain.value = 0.03;
  lfo.connect(lfoGain);
  lfoGain.connect(pinkGain.gain);
  lfo.start();

  pinkSource.connect(pinkGain);
  whiteSource.connect(bpFilter);
  bpFilter.connect(whiteGain);

  const merger = audioCtx.createGain();
  merger.gain.value = 1;
  pinkGain.connect(merger);
  whiteGain.connect(merger);

  pinkSource.start();
  whiteSource.start();

  return merger;
}

function createCafeSound() {
  // 低沉的背景噪音
  const brownSource = createNoiseSource('brown');
  const brownGain = audioCtx.createGain();
  brownGain.gain.value = 0.08;

  // 中频模拟人声
  const pinkSource = createNoiseSource('pink');
  const midFilter = audioCtx.createBiquadFilter();
  midFilter.type = 'bandpass';
  midFilter.frequency.value = 600;
  midFilter.Q.value = 0.3;
  const midGain = audioCtx.createGain();
  midGain.gain.value = 0.04;

  // 调制模拟人声起伏
  const lfo = audioCtx.createOscillator();
  lfo.type = 'sine';
  lfo.frequency.value = 0.2;
  const lfoGain = audioCtx.createGain();
  lfoGain.gain.value = 3;
  lfo.connect(lfoGain);
  lfoGain.connect(midGain.gain);
  lfo.start();

  brownSource.connect(brownGain);
  pinkSource.connect(midFilter);
  midFilter.connect(midGain);

  const merger = audioCtx.createGain();
  brownGain.connect(merger);
  midGain.connect(merger);

  brownSource.start();
  pinkSource.start();

  return merger;
}

function createOceanSound() {
  const brownSource = createNoiseSource('brown');
  const gain = audioCtx.createGain();
  gain.gain.value = 0.12;

  // 低频振荡模拟海浪
  const lfo = audioCtx.createOscillator();
  lfo.type = 'sine';
  lfo.frequency.value = 0.08;
  const lfoGain = audioCtx.createGain();
  lfoGain.gain.value = 0.08;
  lfo.connect(lfoGain);
  lfoGain.connect(gain.gain);
  lfo.start();

  brownSource.connect(gain);
  brownSource.start();

  return gain;
}

function createFireSound() {
  // 棕色噪音 + 高频 crackle
  const brownSource = createNoiseSource('brown');
  const brownGain = audioCtx.createGain();
  brownGain.gain.value = 0.06;

  // 高频 crackle
  const whiteSource = createNoiseSource('white');
  const hpFilter = audioCtx.createBiquadFilter();
  hpFilter.type = 'highpass';
  hpFilter.frequency.value = 2000;
  const crackleGain = audioCtx.createGain();
  crackleGain.gain.value = 0.04;

  // 随机 crackle 调制
  const lfo = audioCtx.createOscillator();
  lfo.type = 'sawtooth';
  lfo.frequency.value = 3;
  const lfoGain = audioCtx.createGain();
  lfoGain.gain.value = 0.03;
  lfo.connect(lfoGain);
  lfoGain.connect(crackleGain.gain);
  lfo.start();

  brownSource.connect(brownGain);
  whiteSource.connect(hpFilter);
  hpFilter.connect(crackleGain);

  const merger = audioCtx.createGain();
  brownGain.connect(merger);
  crackleGain.connect(merger);

  brownSource.start();
  whiteSource.start();

  return merger;
}

function createForestSound() {
  // 低频风噪
  const pinkSource = createNoiseSource('pink');
  const lpFilter = audioCtx.createBiquadFilter();
  lpFilter.type = 'lowpass';
  lpFilter.frequency.value = 800;
  const windGain = audioCtx.createGain();
  windGain.gain.value = 0.06;

  // 鸟鸣模拟：高频振荡器
  const birdOsc = audioCtx.createOscillator();
  birdOsc.type = 'sine';
  birdOsc.frequency.value = 2500;
  const birdGain = audioCtx.createGain();
  birdGain.gain.value = 0.01;

  // 鸟鸣调制
  const birdLfo = audioCtx.createOscillator();
  birdLfo.type = 'square';
  birdLfo.frequency.value = 0.5;
  const birdLfoGain = audioCtx.createGain();
  birdLfoGain.gain.value = 0.01;
  birdLfo.connect(birdLfoGain);
  birdLfoGain.connect(birdGain.gain);
  birdLfo.start();

  // 频率抖动
  const freqLfo = audioCtx.createOscillator();
  freqLfo.type = 'sine';
  freqLfo.frequency.value = 6;
  const freqLfoGain = audioCtx.createGain();
  freqLfoGain.gain.value = 200;
  freqLfo.connect(freqLfoGain);
  freqLfoGain.connect(birdOsc.frequency);
  freqLfo.start();

  pinkSource.connect(lpFilter);
  lpFilter.connect(windGain);
  birdOsc.connect(birdGain);

  const merger = audioCtx.createGain();
  windGain.connect(merger);
  birdGain.connect(merger);

  pinkSource.start();
  birdOsc.start();

  return merger;
}

// ==================== 设置 ====================
function setupSettings() {
  // 时长滑块
  bindSlider('focusDuration', v => { settings.focusDuration = v; onSettingChanged(); });
  bindSlider('shortBreakDuration', v => { settings.shortBreakDuration = v; onSettingChanged(); });
  bindSlider('longBreakDuration', v => { settings.longBreakDuration = v; onSettingChanged(); });
  bindSlider('longBreakInterval', v => { settings.longBreakInterval = v; onSettingChanged(); });

  // 开关
  bindToggle('autoStartBreaks', v => { settings.autoStartBreaks = v; onSettingChanged(); });
  bindToggle('autoStartFocus', v => { settings.autoStartFocus = v; onSettingChanged(); });
  bindToggle('soundEnabled', v => {
    settings.soundEnabled = v;
    if (!v) stopSound();
    onSettingChanged();
  });

  // 声音类型
  document.getElementById('soundType').addEventListener('change', (e) => {
    settings.soundType = e.target.value;
    document.getElementById('soundLabel').textContent = e.target.options[e.target.selectedIndex].text;
    if (isSoundPlaying) createSoundNodes(); // 实时切换
    onSettingChanged();
  });

  // 音量
  bindSlider('soundVolume', v => {
    settings.soundVolume = v / 100;
    if (soundGain) {
      soundGain.gain.value = settings.soundVolume * 0.5;
    }
    onSettingChanged();
  });

  // 清除数据
  document.getElementById('btnResetData').addEventListener('click', async () => {
    const confirmed = await showConfirm('确定要清除所有统计数据吗？此操作不可撤销。');
    if (confirmed) {
      stats = {};
      await saveState({ stats: true });
      renderStats();
    }
  });
}

// ==================== 自定义确认弹窗 ====================
function showConfirm(message) {
  return new Promise(resolve => {
    const overlay = document.getElementById('confirmModal');
    const messageEl = document.getElementById('confirmModalMessage');
    const confirmBtn = document.getElementById('confirmModalConfirm');
    const cancelBtn = document.getElementById('confirmModalCancel');

    messageEl.textContent = message;
    overlay.style.display = '';

    const close = (value) => {
      overlay.style.display = 'none';
      confirmBtn.removeEventListener('click', onConfirm);
      cancelBtn.removeEventListener('click', onCancel);
      resolve(value);
    };

    const onConfirm = () => close(true);
    const onCancel = () => close(false);

    confirmBtn.addEventListener('click', onConfirm);
    cancelBtn.addEventListener('click', onCancel);

    // 点击遮罩关闭
    overlay.onclick = (e) => {
      if (e.target === overlay) close(false);
    };

    // ESC 取消
    const onKey = (e) => {
      if (e.key === 'Escape') {
        close(false);
        document.removeEventListener('keydown', onKey);
      }
    };
    document.addEventListener('keydown', onKey);
  });
}

function onSettingChanged() {
  saveState({ settings: true });

  // 如果计时器空闲，根据待休息或待专注状态更新显示时长
  if (timerState.phase === 'idle') {
    if (timerState.pendingBreak) {
      timerState.duration = timerState.pendingBreak === 'long'
        ? settings.longBreakDuration * 60
        : settings.shortBreakDuration * 60;
    } else {
      timerState.duration = settings.focusDuration * 60;
    }
    updateTimerDisplay();
  }
  updateTimerUI();
  updateTaskSelect();
}

function bindSlider(id, callback) {
  const slider = document.getElementById(id);
  const valEl = document.getElementById(id + 'Val');
  slider.addEventListener('input', () => {
    valEl.textContent = slider.value;
    callback(parseInt(slider.value));
  });
}

function bindToggle(id, callback) {
  const toggle = document.getElementById(id);
  toggle.addEventListener('change', () => {
    callback(toggle.checked);
  });
}

function renderSettings() {
  document.getElementById('focusDuration').value = settings.focusDuration;
  document.getElementById('focusDurationVal').textContent = settings.focusDuration;
  document.getElementById('shortBreakDuration').value = settings.shortBreakDuration;
  document.getElementById('shortBreakDurationVal').textContent = settings.shortBreakDuration;
  document.getElementById('longBreakDuration').value = settings.longBreakDuration;
  document.getElementById('longBreakDurationVal').textContent = settings.longBreakDuration;
  document.getElementById('longBreakInterval').value = settings.longBreakInterval;
  document.getElementById('longBreakIntervalVal').textContent = settings.longBreakInterval;

  document.getElementById('autoStartBreaks').checked = settings.autoStartBreaks;
  document.getElementById('autoStartFocus').checked = settings.autoStartFocus;

  document.getElementById('soundEnabled').checked = settings.soundEnabled;
  document.getElementById('soundType').value = settings.soundType;
  document.getElementById('soundVolume').value = settings.soundVolume * 100;
  document.getElementById('soundVolumeVal').textContent = Math.round(settings.soundVolume * 100);

  // 更新声音标签
  const soundTypeEl = document.getElementById('soundType');
  document.getElementById('soundLabel').textContent =
    soundTypeEl.options[soundTypeEl.selectedIndex].text;
}

// ==================== 监听 storage 变化 ====================
chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== 'local') return;

  let needUpdate = false;
  if (changes.timerState) {
    timerState = changes.timerState.newValue;
    needUpdate = true;
  }
  if (changes.settings) {
    settings = { ...settings, ...changes.settings.newValue };
    needUpdate = true;
  }
  if (changes.tasks) {
    tasks = changes.tasks.newValue || [];
    needUpdate = true;
  }
  if (changes.stats) {
    stats = changes.stats.newValue || {};
    needUpdate = true;
  }

  if (needUpdate) {
    if (timerState.phase === 'idle') stopSound();
    updateTimerUI();
    updateTaskSelect();
    if (currentTab === 'stats') renderStats();
    if (currentTab === 'tasks') renderTasks();
  }
});
