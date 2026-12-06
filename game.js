(() => {
  'use strict';

  const CONFIG = {
    startBalance: 1000,
    minBet: 10,
    maxBet: 100000,
    betStep: 10,
    dailyBonus: 250,
    storageKey: 'neonClubSave_v2',
    symbols: [
      { emoji: '🍋', weight: 25, multiplier: 6, name: 'Лимонная удача' },
      { emoji: '🍒', weight: 22, multiplier: 10, name: 'Вишнёвый бум' },
      { emoji: '🙂', weight: 18, multiplier: 8, name: 'Улыбка' },
      { emoji: '🍀', weight: 14, multiplier: 9, name: 'Клевер' },
      { emoji: '⭐', weight: 10, multiplier: 15, name: 'Звёздный джекпот' },
      { emoji: '7️⃣', weight: 7, multiplier: 20, name: '777 Triple' },
      { emoji: '💎', weight: 4, multiplier: 30, name: 'Mega Jackpot' }
    ],
    pairMultiplier: 1.5,
    xpPerSpin: 10
  };

  const $ = (id) => document.getElementById(id);
  const els = {
    balance: $('balance'), balanceHint: $('balanceHint'), bet: $('betValue'),
    level: $('level'), levelName: $('levelName'), xpBar: $('xpBar'), xpText: $('xpText'),
    bestWin: $('bestWin'), games: $('gamesPlayed'), wins: $('wins'),
    totalWon: $('totalWon'), winRate: $('winRate'), round: $('roundNumber'),
    message: $('resultMessage'), messageText: $('resultText'),
    spin: $('spinButton'), spinLabel: $('spinLabel'), down: $('betDown'), up: $('betUp'),
    bonus: $('dailyBonus'), toast: $('toast'), overlay: $('winOverlay'),
    winTitle: $('winTitle'), winDescription: $('winDescription'), winAmount: $('winAmount'),
    sound: $('soundToggle')
  };
  const reels = [0, 1, 2].map(i => $(`reel${i}`));
  const LEVELS = [
    { xp: 0, name: 'Новичок' }, { xp: 250, name: 'Любитель' },
    { xp: 650, name: 'Игрок' }, { xp: 1300, name: 'Профи' },
    { xp: 2400, name: 'Хайроллер' }, { xp: 4000, name: 'Легенда' }
  ];

  let state = loadState();
  let spinning = false;
  let bet = Math.min(50, Math.max(CONFIG.minBet, state.balance));
  let toastTimer;
  let audioContext = null;
  let soundEnabled = true;

  function freshState() {
    return {
      balance: CONFIG.startBalance, games: 0, wins: 0, totalWon: 0,
      bestWin: 0, xp: 0, round: 1, lastBonus: '', bonusStreak: 0
    };
  }
  function loadState() {
    try {
      const raw = localStorage.getItem(CONFIG.storageKey);
      if (!raw) return freshState();
      const saved = JSON.parse(raw);
      const base = freshState();
      for (const key of Object.keys(base)) {
        if (typeof saved[key] === typeof base[key] && Number.isFinite(saved[key]) || key === 'lastBonus' && typeof saved[key] === 'string') {
          base[key] = saved[key];
        }
      }
      base.balance = Math.max(0, Math.floor(base.balance));
      return base;
    } catch { return freshState(); }
  }
  function save() {
    try { localStorage.setItem(CONFIG.storageKey, JSON.stringify(state)); }
    catch { showToast('Не удалось сохранить прогресс в браузере'); }
  }
  const format = (n) => Math.floor(n).toLocaleString('ru-RU');
  function updateUI() {
    els.balance.textContent = format(state.balance);
    els.bet.textContent = format(bet);
    els.bestWin.textContent = format(state.bestWin);
    els.games.textContent = format(state.games);
    els.wins.textContent = format(state.wins);
    els.totalWon.textContent = format(state.totalWon);
    els.winRate.textContent = state.games ? `${Math.round(state.wins / state.games * 100)}%` : '0%';
    els.round.textContent = `ROUND #${String(state.round).padStart(4, '0')}`;
    const levelIndex = LEVELS.reduce((idx, item, i) => state.xp >= item.xp ? i : idx, 0);
    const current = LEVELS[levelIndex];
    const next = LEVELS[levelIndex + 1];
    els.level.textContent = String(levelIndex + 1).padStart(2, '0');
    els.levelName.textContent = current.name;
    const progress = next ? (state.xp - current.xp) / (next.xp - current.xp) * 100 : 100;
    els.xpBar.style.width = `${Math.min(100, progress)}%`;
    els.xpText.textContent = next ? `${format(state.xp - current.xp)} / ${format(next.xp - current.xp)} XP` : 'МАКСИМАЛЬНЫЙ УРОВЕНЬ';
    const today = new Date().toLocaleDateString('en-CA');
    const claimed = state.lastBonus === today;
    els.bonus.disabled = claimed;
    els.bonus.innerHTML = claimed ? 'Бонус получен ✓' : 'Забрать бонус <span>↗</span>';
    els.balanceHint.textContent = claimed ? 'Удачи в сегодняшней сессии' : 'Ежедневный бонус ждёт тебя';
    els.spin.disabled = spinning || state.balance < CONFIG.minBet;
    els.spinLabel.textContent = state.balance < CONFIG.minBet ? 'НЕТ МОНЕТ' : spinning ? 'УДАЧИ…' : 'КРУТИТЬ БАРАБАНЫ';
    els.down.disabled = spinning || bet <= CONFIG.minBet;
    els.up.disabled = spinning || bet >= Math.min(CONFIG.maxBet, state.balance);
    document.querySelectorAll('[data-bet]').forEach(btn => {
      const selected = btn.dataset.bet === String(bet) || btn.dataset.bet === 'max' && bet === Math.min(CONFIG.maxBet, state.balance);
      btn.classList.toggle('selected', selected);
    });
  }
  function setMessage(text, type = '') {
    els.message.className = `result-message ${type}`;
    els.messageText.textContent = text;
  }
  function showToast(text) {
    els.toast.textContent = text;
    els.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => els.toast.classList.remove('show'), 2600);
  }
  function playTone(freq = 440, duration = .08, type = 'sine', volume = .035) {
    if (!soundEnabled) return;
    try {
      audioContext ||= new (window.AudioContext || window.webkitAudioContext)();
      const osc = audioContext.createOscillator();
      const gain = audioContext.createGain();
      osc.type = type; osc.frequency.value = freq;
      gain.gain.setValueAtTime(volume, audioContext.currentTime);
      gain.gain.exponentialRampToValueAtTime(.001, audioContext.currentTime + duration);
      osc.connect(gain); gain.connect(audioContext.destination);
      osc.start(); osc.stop(audioContext.currentTime + duration);
    } catch { /* Audio is optional. */ }
  }
  function randomSymbol() {
    const total = CONFIG.symbols.reduce((sum, s) => sum + s.weight, 0);
    let roll = Math.random() * total;
    for (const symbol of CONFIG.symbols) {
      roll -= symbol.weight;
      if (roll < 0) return symbol;
    }
    return CONFIG.symbols[0];
  }
  function evaluate(result, stake) {
    const [a, b, c] = result;
    if (a.emoji === b.emoji && b.emoji === c.emoji) {
      return { payout: stake * a.multiplier, multiplier: a.multiplier, label: a.name, jackpot: a.emoji === '💎' || a.emoji === '7️⃣' };
    }
    const counts = new Map();
    result.forEach(s => counts.set(s.emoji, (counts.get(s.emoji) || 0) + 1));
    if ([...counts.values()].some(count => count === 2)) {
      return { payout: stake * CONFIG.pairMultiplier, multiplier: CONFIG.pairMultiplier, label: 'Красивая пара!' };
    }
    return { payout: 0, multiplier: 0, label: 'Почти! Следующий спин может быть твоим' };
  }
  function setBet(value) {
    if (spinning) return;
    const next = Math.max(CONFIG.minBet, Math.min(CONFIG.maxBet, Math.floor(value / CONFIG.betStep) * CONFIG.betStep, state.balance));
    if (next < CONFIG.minBet) { showToast('Нужно хотя бы 10 монет для игры'); return; }
    bet = next;
    updateUI();
  }
  function claimBonus() {
    const today = new Date().toLocaleDateString('en-CA');
    if (state.lastBonus === today) return;
    state.bonusStreak += 1;
    const reward = CONFIG.dailyBonus + Math.min(state.bonusStreak - 1, 6) * 25;
    state.lastBonus = today;
    state.balance += reward;
    save(); updateUI();
    showToast(`Ежедневный бонус: +${format(reward)} монет ✨`);
    playTone(660, .15); setTimeout(() => playTone(880, .18), 100);
  }
  function showBigWin(result, payout) {
    els.winTitle.textContent = result.jackpot ? 'MEGA WIN!' : 'НЕВЕРОЯТНО!';
    els.winDescription.textContent = result.label;
    els.winAmount.textContent = `+${format(payout)}`;
    els.overlay.classList.add('show');
    els.overlay.setAttribute('aria-hidden', 'false');
    for (let i = 0; i < 5; i++) setTimeout(() => playTone(520 + i * 100, .13, 'triangle', .04), i * 90);
  }
  function closeWin() {
    els.overlay.classList.remove('show');
    els.overlay.setAttribute('aria-hidden', 'true');
  }

  function spin() {
    if (spinning) return;
    if (state.balance < bet || bet < CONFIG.minBet) { showToast('Недостаточно монет для этой ставки'); return; }
    spinning = true;
    const stake = bet;
    state.balance -= stake;
    state.games += 1;
    state.round += 1;
    state.xp += CONFIG.xpPerSpin;
    save(); updateUI();
    setMessage('Барабаны набирают скорость…');
    reels.forEach((reel, i) => {
      reel.classList.remove('winner', 'stopped');
      reel.classList.add('spinning');
      reel.querySelector('span').textContent = CONFIG.symbols[(i + 1) % CONFIG.symbols.length].emoji;
    });
    const result = [randomSymbol(), randomSymbol(), randomSymbol()];
    const delays = [850, 1320, 1800];
    result.forEach((symbol, i) => {
      setTimeout(() => {
        const reel = reels[i];
        reel.classList.remove('spinning');
        reel.classList.add('stopped');
        reel.querySelector('span').textContent = symbol.emoji;
        playTone(330 + i * 100, .09, 'triangle');
        if (i === 2) finishSpin(result, stake);
      }, delays[i]);
    });
  }
  function finishSpin(result, stake) {
    const outcome = evaluate(result, stake);
    if (outcome.payout > 0) {
      state.balance += outcome.payout;
      state.wins += 1;
      state.totalWon += outcome.payout;
      state.bestWin = Math.max(state.bestWin, outcome.payout);
      reels.forEach(reel => reel.classList.add('winner'));
      setMessage(`${outcome.label} · выплата ×${outcome.multiplier}`, 'good');
      if (outcome.multiplier >= 8) showBigWin(outcome, outcome.payout);
      else playTone(740, .22, 'triangle', .05);
    } else {
      setMessage(outcome.label, 'bad');
    }
    spinning = false;
    bet = Math.min(bet, Math.max(CONFIG.minBet, Math.floor(state.balance / CONFIG.betStep) * CONFIG.betStep));
    save(); updateUI();
    if (state.balance < CONFIG.minBet) {
      setMessage('Монеты закончились. Забери ежедневный бонус, чтобы продолжить.', 'bad');
      showToast('Баланс на нуле — ежедневный бонус поможет вернуться');
    }
  }

  els.spin.addEventListener('click', spin);
  els.down.addEventListener('click', () => setBet(bet - CONFIG.betStep));
  els.up.addEventListener('click', () => setBet(bet + CONFIG.betStep));
  document.querySelectorAll('[data-bet]').forEach(btn => btn.addEventListener('click', () => {
    setBet(btn.dataset.bet === 'max' ? Math.min(CONFIG.maxBet, state.balance) : Number(btn.dataset.bet));
  }));
  els.bonus.addEventListener('click', claimBonus);
  $('closeWin').addEventListener('click', closeWin);
  els.overlay.addEventListener('click', (event) => { if (event.target === els.overlay) closeWin(); });
  els.sound.addEventListener('click', () => {
    soundEnabled = !soundEnabled;
    els.sound.textContent = soundEnabled ? '♫' : '♪';
    els.sound.style.color = soundEnabled ? '#b9c1df' : '#697491';
    showToast(soundEnabled ? 'Звуковые эффекты включены' : 'Звуковые эффекты выключены');
    if (soundEnabled) playTone(660, .1);
  });
  $('resetButton').addEventListener('click', () => {
    if (spinning) return;
    if (!confirm('Сбросить весь прогресс и начать с 1 000 монет?')) return;
    state = freshState(); bet = 50;
    save(); updateUI(); setMessage('Новая игра начинается прямо сейчас');
    showToast('Прогресс сброшен');
  });
  document.addEventListener('keydown', (event) => {
    if ((event.code === 'Space' || event.code === 'Enter') && !['BUTTON', 'INPUT'].includes(document.activeElement.tagName)) {
      event.preventDefault(); spin();
    }
    if (event.code === 'Escape') closeWin();
  });
  updateUI();
})();
